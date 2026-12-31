import { Router, type Request } from "express";
import { z } from "zod";
import {
  query,
  one,
  transaction,
  type DB,
} from "../../infrastructure/database.js";
import {
  assert,
  uuid,
  text,
  money,
  date,
  paging,
  priority,
} from "../../core/http.js";
import {
  permit,
  scopeSQL,
  taskScopeSQL,
  caseAssignmentSQL,
  caseAccess,
  has,
} from "../../core/auth.js";
import { audit } from "../../core/audit.js";
import { branchCode, customerBranchSQL } from "../../core/branches.js";
import { assignableEmployeeSQL } from "../../core/workflow-permissions.js";
import { createTask } from "../operations/create-task.js";
import { recordTaskReport } from "../operations/task-reports.js";
import {
  recordTaskIssue,
  withdrawTaskIssue,
} from "../operations/task-issues.js";
import { taskProgressSQL } from "../operations/task-progress.js";
import {
  companyNameLockKey,
  editIntakeCustomer,
  findCompaniesByName,
  resolveIntakeCustomer,
} from "./intake-customer.js";
import {
  editIntakeServices,
  intakeServiceRows,
  serviceChanges,
} from "./intake-services.js";
export const crm = Router();
crm.post(
  "/cases/:caseId/services/:id/status",
  permit("cases.write"),
  async (req, res) => {
    const caseId = uuid.parse(req.params.caseId),
      id = uuid.parse(req.params.id);
    const d = z
      .object({
        status: z.enum(["WAITING", "PROCESSING", "COMPLETED"]),
        reason: text,
      })
      .parse(req.body);
    await transaction(async (db) => {
      const c = await caseAccess(req, caseId, db, true);
      assert(
        !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(c.status),
        "Hồ sơ đã đóng",
        409,
      );
      const before = await one(
        "SELECT * FROM case_services WHERE id=$1 AND case_id=$2 FOR UPDATE",
        [id, caseId],
        db,
      );
      assert(before);
      if (d.status === "COMPLETED")
        assert(
          !(await one(
            "SELECT id FROM tasks WHERE service_id=$1 AND status<>'COMPLETED' LIMIT 1",
            [id],
            db,
          )),
          "Dịch vụ còn đầu việc chưa hoàn thành",
          409,
        );
      await query(
        "UPDATE case_services SET status=$1 WHERE id=$2",
        [d.status, id],
        db,
      );
      await audit(
        db,
        req,
        "SERVICE_STATUS",
        "case_services",
        id,
        { status: before.status },
        d,
      );
    });
    res.json({ ok: true });
  },
);
const optional = z.string().trim().max(3000).optional().default("");
const customerSchema = z.object({
  name: text,
  kind: z.enum(["PERSONAL", "BUSINESS"]),
  company_id: uuid.or(z.literal("")).nullable().optional(),
  contact_name: optional,
  phone: z
    .string()
    .regex(/^[+\d\s().-]{6,25}$/)
    .or(z.literal(""))
    .optional()
    .default(""),
  email: z.email().or(z.literal("")).optional().default(""),
  address: optional,
  tax_code: optional,
  notes: optional,
  source: optional,
});
const employeeCompanySchema = z.strictObject({
  ...customerSchema.pick({
    name: true,
    contact_name: true,
    phone: true,
    email: true,
    address: true,
    tax_code: true,
  }).shape,
  kind: z.literal("BUSINESS"),
});
const canEditCompany = (req: Request) =>
  has(req, "customers.read") && has(req, "customers.create_company");

function customerScope(req: Request, alias: string, param: number) {
  if (req.auth.scope === "ALL") return "TRUE";
  const directlyVisible = (customer: string) =>
    `(${customer}.created_by=$${param} OR ${customer}.id IN (
      SELECT x.customer_id FROM cases x WHERE ${scopeSQL(req, "x", param)}
    ))`;
  return `(${directlyVisible(alias)} OR (${alias}.kind='BUSINESS' AND ${alias}.id IN (
    SELECT member.company_id FROM customers member WHERE member.company_id IS NOT NULL
      AND member.archived_at IS NULL AND ${directlyVisible("member")}
  )))`;
}

const customerReadColumns = (req: Request) =>
  req.auth.scope === "ALL"
    ? "c.*"
    : `c.id,c.code,c.kind,c.name,c.company_id,c.contact_name,c.phone,c.email,c.address,
       CASE WHEN c.kind='BUSINESS' THEN c.tax_code END AS tax_code`;

async function validateCompany(req: Request, db: DB, companyId: string) {
  const company = await one(
    `SELECT co.id FROM customers co WHERE co.id=$1 AND co.kind='BUSINESS' AND co.archived_at IS NULL AND ${customerScope(req, "co", 2)} FOR SHARE OF co`,
    [companyId, ...(req.auth.scope === "ALL" ? [] : [req.auth.id])],
    db,
  );
  assert(company, "Công ty không tồn tại hoặc đã lưu trữ", 400);
}

crm.get("/customers", permit("customers.read"), async (req, res) => {
  const p = paging(req);
  const kind = z.enum(["PERSONAL", "BUSINESS", ""]).parse(req.query.kind || "");
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const where = `c.archived_at IS NULL AND (c.name ILIKE $1 OR c.code ILIKE $1 OR c.phone ILIKE $1) AND ($2='' OR c.kind=$2) AND $3::uuid IS NOT NULL AND ${customerScope(req, "c", 3)} AND ${customerBranchSQL("c", 4)}`;
  const params = [`%${p.q}%`, kind, req.auth.id, branch];
  const order =
    p.sort === "name"
      ? "c.name"
      : `c.created_at ${p.sort === "oldest" ? "ASC" : "DESC"}`;
  const rows = await query(
    `SELECT ${customerReadColumns(req)},co.name AS company_name,
       (c.created_by IS NOT DISTINCT FROM $3) AS created_by_me,
       (SELECT count(*)::int FROM cases x WHERE x.customer_id=c.id AND ($4::text IS NULL OR x.branch=$4) AND ${scopeSQL(req, "x", 3)}) AS case_count
     FROM customers c LEFT JOIN customers co ON co.id=c.company_id AND ${customerScope(req, "co", 3)}
     WHERE ${where} ORDER BY ${order},c.id LIMIT $5 OFFSET $6`,
    [...params, p.limit, p.offset],
  );
  const total = await one(
    `SELECT count(*)::int AS total FROM customers c WHERE ${where}`,
    params,
  );
  res.json({ items: rows, total: total!.total, page: p.page, limit: p.limit });
});
crm.post("/customers", async (req, res) => {
  const canManageCustomers = has(req, "customers.write");
  assert(
    canManageCustomers ||
      (req.body?.kind === "BUSINESS" && has(req, "customers.create_company")),
    "Bạn không có quyền tạo bản ghi khách hàng này",
    403,
  );
  const d = customerSchema
    .extend({ branch: branchCode.optional() })
    .parse(req.body);
  const companyId = d.company_id || null;
  assert(
    !companyId || d.kind === "PERSONAL",
    "Chỉ khách hàng cá nhân mới thuộc công ty",
    400,
  );
  const result = await transaction(async (db) => {
    if (companyId) await validateCompany(req, db, companyId);
    if (d.kind === "BUSINESS") {
      await query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [companyNameLockKey(d.name)],
        db,
      );
      const existing = await findCompaniesByName(db, d.name);
      assert(existing.length === 0, "Tên công ty đã tồn tại.", 409);
    }
    const row = await one(
      `INSERT INTO customers(name,kind,contact_name,phone,email,address,tax_code,notes,source,created_by,company_id,registered_branch) VALUES($1,$2,$3,NULLIF($4,''),NULLIF($5,''),$6,NULLIF($7,''),$8,$9,$10,$11,$12) RETURNING *`,
      [
        d.name,
        d.kind,
        d.contact_name,
        d.phone,
        d.email,
        d.address,
        d.tax_code,
        d.notes,
        d.source,
        req.auth.id,
        companyId,
        d.kind === "BUSINESS"
          ? (d.branch ?? (canManageCustomers ? null : "HCM"))
          : null,
      ],
      db,
    );
    await audit(db, req, "CREATE", "customers", row!.id, null, row);
    return row;
  });
  res.status(201).json(result);
});
crm.get("/customers/:id", permit("customers.read"), async (req, res) => {
  const id = uuid.parse(req.params.id);
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const params = [id, req.auth.id, branch];
  const row = await one(
    `SELECT ${customerReadColumns(req)},co.name AS company_name FROM customers c LEFT JOIN customers co ON co.id=c.company_id AND ${customerScope(req, "co", 2)} WHERE c.id=$1 AND $2::uuid IS NOT NULL AND ${customerScope(req, "c", 2)} AND ${customerBranchSQL("c", 3)}`,
    params,
  );
  assert(row);
  const cases = await query(
    `SELECT c.id,c.code,c.status,c.due_at FROM cases c WHERE c.customer_id=$1 AND $2::uuid IS NOT NULL AND ($3::text IS NULL OR c.branch=$3) AND ${scopeSQL(req, "c", 2)} ORDER BY c.created_at DESC`,
    params,
  );
  const contacts =
    req.auth.scope === "ALL"
      ? await query(
          "SELECT cc.*,u.name AS actor_name FROM customer_contacts cc LEFT JOIN users u ON u.id=cc.created_by WHERE customer_id=$1 ORDER BY created_at DESC",
          [id],
        )
      : [];
  const members =
    row.kind === "BUSINESS"
      ? await query(
          `SELECT c.id,c.code,c.name,c.phone,c.email,
              CASE
                WHEN bool_or(dossier.status='COMPLETED')
                  AND NOT bool_or(dossier.status IN ('PREPARING','PROCESSING','WAITING'))
                THEN 'COMPLETED'
                ELSE 'PROCESSING'
              END AS status
           FROM customers c
           LEFT JOIN cases dossier ON dossier.customer_id=c.id AND ($3::text IS NULL OR dossier.branch=$3) AND ${scopeSQL(req, "dossier", 2)}
           WHERE c.company_id=$1 AND c.archived_at IS NULL AND $2::uuid IS NOT NULL
             AND ($3::text IS NULL OR dossier.id IS NOT NULL) AND ${customerScope(req, "c", 2)}
           GROUP BY c.id
           ORDER BY c.name,c.id`,
          params,
        )
      : [];
  res.json({ ...row, cases, contacts, members });
});
crm.patch("/customers/:id", async (req, res) => {
  const canManageCustomers = has(req, "customers.write");
  assert(
    canManageCustomers ||
      (canEditCompany(req) && req.body?.kind === "BUSINESS"),
    "Bạn không có quyền sửa khách hàng",
    403,
  );
  const id = uuid.parse(req.params.id);
  const d = canManageCustomers
    ? customerSchema.parse(req.body)
    : {
        ...employeeCompanySchema.parse(req.body),
        company_id: undefined,
        notes: "",
        source: "",
      };
  assert(
    !d.company_id || d.kind === "PERSONAL",
    "Chỉ khách hàng cá nhân mới thuộc công ty",
    400,
  );
  assert(d.company_id !== id, "Khách hàng không thể thuộc chính mình", 400);
  const result = await transaction(async (db) => {
    if (d.kind === "BUSINESS")
      await query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [companyNameLockKey(d.name)],
        db,
      );
    const before = await one(
      `SELECT c.* FROM customers c WHERE c.id=$1 AND c.archived_at IS NULL
       AND $2::uuid IS NOT NULL AND ${customerScope(req, "c", 2)} FOR UPDATE`,
      [id, req.auth.id],
      db,
    );
    assert(before);
    assert(
      canManageCustomers
        ? req.auth.scope === "ALL" || before.created_by === req.auth.id
        : before.kind === "BUSINESS",
      "Không có quyền sửa khách hàng",
      403,
    );
    if (
      d.kind === "BUSINESS" &&
      (before.kind !== "BUSINESS" ||
        companyNameLockKey(before.name) !== companyNameLockKey(d.name))
    ) {
      const matchingCompanies = await findCompaniesByName(db, d.name, false);
      assert(
        matchingCompanies.every((company) => company.id === id),
        "Tên công ty đã tồn tại.",
        409,
      );
    }
    if (before.kind === "BUSINESS" && d.kind === "PERSONAL") {
      const member = await one(
        "SELECT id FROM customers WHERE company_id=$1 LIMIT 1",
        [id],
        db,
      );
      assert(
        !member,
        "Hãy chuyển hoặc gỡ khách hàng khỏi công ty trước khi đổi nhóm",
        409,
      );
    }
    const companyId =
      d.kind === "PERSONAL"
        ? d.company_id === undefined
          ? before.company_id
          : d.company_id || null
        : null;
    if (companyId && companyId !== before.company_id)
      await validateCompany(req, db, companyId);
    const row = await one(
      `UPDATE customers SET name=$1,kind=$2,contact_name=$3,phone=NULLIF($4,''),email=NULLIF($5,''),address=$6,tax_code=NULLIF($7,''),notes=$8,source=$9,company_id=$10,
       registered_branch=CASE WHEN $2='BUSINESS' THEN registered_branch END,updated_at=now() WHERE id=$11 RETURNING *`,
      [
        d.name,
        d.kind,
        d.contact_name,
        d.phone,
        d.email,
        d.address,
        d.tax_code,
        canManageCustomers ? d.notes : before.notes,
        canManageCustomers ? d.source : before.source,
        companyId,
        id,
      ],
      db,
    );
    await audit(db, req, "UPDATE", "customers", id, before, row);
    return row;
  });
  res.json(canManageCustomers ? result : { id, name: result!.name });
});
crm.post("/customers/:id/archive", async (req, res) => {
  const canManageCustomers = has(req, "customers.write");
  assert(canManageCustomers || canEditCompany(req), "Không có quyền", 403);
  const id = uuid.parse(req.params.id);
  const { reason } = z.object({ reason: text }).parse(req.body);
  await transaction(async (db) => {
    const before = await one(
      `SELECT c.* FROM customers c WHERE c.id=$1 AND $2::uuid IS NOT NULL
       AND ${customerScope(req, "c", 2)} FOR UPDATE OF c`,
      [id, req.auth.id],
      db,
    );
    assert(before);
    assert(
      canManageCustomers || before.kind === "BUSINESS",
      "Không có quyền",
      403,
    );
    if (before.archived_at) return;
    await query("UPDATE customers SET archived_at=now() WHERE id=$1", [id], db);
    await audit(db, req, "ARCHIVE", "customers", id, before, { reason });
  });
  res.json({ ok: true });
});
crm.post(
  "/customers/:id/contacts",
  permit("customers.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const { note } = z.object({ note: text }).parse(req.body);
    await transaction(async (db) => {
      const c = await one(
        "SELECT id,created_by FROM customers WHERE id=$1",
        [id],
        db,
      );
      assert(c);
      assert(
        req.auth.scope === "ALL" || c.created_by === req.auth.id,
        "Không có quyền",
        403,
      );
      const row = await one(
        "INSERT INTO customer_contacts(customer_id,note,created_by) VALUES($1,$2,$3) RETURNING *",
        [id, note, req.auth.id],
        db,
      );
      await audit(db, req, "CONTACT", "customers", id, null, row);
    });
    res.status(201).json({ ok: true });
  },
);

crm.get("/catalog", async (req, res) => {
  const canChooseAssignees =
    req.auth.scope === "ALL" || has(req, "cases.intake");
  res.json({
    services: await query(
      "SELECT id,name,description,active" +
        (has(req, "finance.read") || has(req, "cases.write")
          ? ",default_price"
          : "") +
        " FROM service_catalog ORDER BY name",
    ),
    caseTypes: await query("SELECT * FROM case_types ORDER BY name"),
    expenseCategories: has(req, "finance.read")
      ? await query("SELECT * FROM expense_categories ORDER BY name")
      : [],
    employees: await query(
      `SELECT u.id,u.name FROM users u WHERE active${req.auth.scope === "ALL" ? "" : " AND u.id=$1"} ORDER BY name`,
      req.auth.scope === "ALL" ? [] : [req.auth.id],
    ),
    assignees: await query(
      `SELECT u.id,u.name FROM users u WHERE ${assignableEmployeeSQL}${canChooseAssignees ? "" : " AND u.id=$1"} ORDER BY u.name,u.id`,
      canChooseAssignees ? [] : [req.auth.id],
    ),
  });
});
crm.get("/cases/intake-companies", async (req, res) => {
  assert(
    has(req, "cases.intake") || has(req, "cases.write"),
    "Bạn không có quyền tiếp nhận hồ sơ",
    403,
  );
  const { q, limit, offset } = paging(req);
  const items = await query(
    `SELECT id,name,code FROM customers
     WHERE kind='BUSINESS' AND archived_at IS NULL AND (name ILIKE $1 OR code ILIKE $1)
     ORDER BY name,id LIMIT $2 OFFSET $3`,
    [`%${q.trim()}%`, limit, offset],
  );
  res.json({ items });
});

const openCaseStatuses = ["PREPARING", "PROCESSING", "WAITING"];
const claimableService = `s.self_assignable AND s.owner_id IS NULL AND s.status='WAITING'
  AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.service_id=s.id)`;
const hasClaimableWork = `EXISTS (
  SELECT 1 FROM case_services s WHERE s.case_id=c.id AND ${claimableService}
)`;
const availableWorkCases = `c.status IN ('PREPARING','PROCESSING','WAITING') AND ${hasClaimableWork}`;
const reopenableTask = (actor: string) => `
  t.assignee_id=${actor} AND t.status='COMPLETED'
  AND (SELECT h.actor_id FROM task_status_history h
       WHERE h.task_id=t.id AND h.new_status='COMPLETED'
       ORDER BY h.created_at DESC,h.id DESC LIMIT 1)=${actor}
  AND NOT EXISTS(SELECT 1 FROM commission_records cr
    WHERE cr.task_id=t.id AND cr.status IN ('PENDING','APPROVED','PAID'))`;
const employeeCreatedCase = `c.created_by IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM admin_accounts aa WHERE aa.user_id=c.created_by
)`;
const postedWorkVisible = (actor: number) =>
  `(c.created_by=$${actor} OR NOT (${employeeCreatedCase}))`;
const createdByCoordinator = `EXISTS (
  SELECT 1 FROM admin_accounts aa WHERE aa.user_id=c.created_by AND aa.level=2
)`;
const canEditEmployeeIntake = (req: Request) =>
  req.auth.adminLevel === 0 &&
  has(req, "cases.intake") &&
  has(req, "cases.read");

async function employeeIntakeCase(
  req: Request,
  id: string,
  db: DB,
  lock = false,
) {
  const dossier = await one(
    `SELECT c.*, ${createdByCoordinator} AS coordinator_intake
     FROM cases c WHERE c.id=$1 AND (
       c.created_by=$2 OR ${caseAssignmentSQL("c", 2)} OR ${createdByCoordinator}
     )${lock ? " FOR UPDATE OF c" : ""}`,
    [id, req.auth.id],
    db,
  );
  assert(dossier, "Không tìm thấy hồ sơ", 404);
  const ownIntake = dossier.created_by === req.auth.id;
  if (!ownIntake) {
    assert(dossier.coordinator_intake, "Bạn không có quyền sửa hồ sơ này", 403);
    const visibility = await one(
      `SELECT (${caseAssignmentSQL("c", 2)} OR ($3::boolean AND ${hasClaimableWork}
                AND c.status IN ('PREPARING','PROCESSING','WAITING'))) AS visible
       FROM cases c WHERE c.id=$1`,
      [id, req.auth.id, has(req, "tasks.read")],
      db,
    );
    assert(visibility?.visible, "Không tìm thấy hồ sơ", 404);
  }
  assert(openCaseStatuses.includes(dossier.status), "Hồ sơ đã đóng", 409);
  return { dossier, ownIntake };
}

crm.get("/cases", permit("cases.read"), async (req, res) => {
  const p = paging(req);
  const f = z
    .object({
      status: z
        .enum([
          "",
          "PREPARING",
          "PROCESSING",
          "WAITING",
          "COMPLETED",
          "CANCELLED",
          "ARCHIVED",
        ])
        .default(""),
      owner: uuid.or(z.literal("")).default(""),
      type: uuid.or(z.literal("")).default(""),
      service: uuid.or(z.literal("")).default(""),
      kind: z.enum(["", "PERSONAL", "BUSINESS"]).default(""),
      deadline: z.enum(["", "overdue", "upcoming"]).default(""),
      assignee: uuid.or(z.literal("")).default(""),
      task_status: z
        .enum(["", "WAITING", "PROCESSING", "COMPLETED", "DECLINED"])
        .default(""),
      task_deadline: z.enum(["", "overdue", "upcoming"]).default(""),
      from: date.or(z.literal("")).default(""),
      to: date.or(z.literal("")).default(""),
      stage: z.string().max(100).default(""),
      view: z
        .enum(["assigned", "work", "service-results", "mine"])
        .default("assigned"),
      branch: branchCode.optional(),
      search_by: z.enum(["all", "names", "customer_company"]).default("all"),
    })
    .parse(req.query);
  const params: any[] = [
    `%${p.q}%`,
    f.status,
    f.owner || null,
    f.type || null,
    f.service || null,
    f.kind,
    f.deadline,
    f.from || null,
    f.to || null,
    f.stage,
    req.auth.id,
    f.branch ?? null,
  ];
  const browse =
    f.view === "work" && req.auth.adminLevel === 0 && has(req, "tasks.read");
  const serviceResults =
    f.view === "service-results" &&
    ((req.auth.adminLevel === 0 && has(req, "tasks.read")) ||
      (req.auth.scope === "ALL" && has(req, "cases.write")));
  const workList = browse || serviceResults;
  const showIntakeUser = workList && req.auth.scope === "ALL";
  const adminTaskView =
    serviceResults && req.auth.scope === "ALL" && has(req, "tasks.read");
  const employeeResults =
    req.auth.adminLevel === 0 &&
    has(req, "tasks.report") &&
    has(req, "tasks.update");
  const visible =
    f.view === "mine"
      ? "c.created_by=$11"
      : browse
        ? `${availableWorkCases} AND ${postedWorkVisible(11)}`
        : serviceResults && req.auth.adminLevel === 0
          ? "c.created_by=$11 AND c.status IN ('PREPARING','PROCESSING','WAITING')"
          : scopeSQL(req, "c", 11);
  const customerCompanyMatch = "c.company_name ILIKE $1 OR cu.name ILIKE $1";
  const namesMatch = `${customerCompanyMatch} OR EXISTS (
    SELECT 1 FROM case_types type WHERE type.id=c.type_id AND type.name ILIKE $1
  )`;
  const searchMatch = {
    all: `c.code ILIKE $1 OR ${namesMatch}${adminTaskView ? ` OR c.payment_code ILIKE $1
      OR EXISTS (SELECT 1 FROM tasks t WHERE t.case_id=c.id AND t.title ILIKE $1)` : ""}`,
    names: namesMatch,
    customer_company: `$1='%%' OR ${customerCompanyMatch}`,
  }[f.search_by];
  const serviceMatch = `($5::uuid IS NULL OR EXISTS (
    SELECT 1 FROM case_services s WHERE s.case_id=c.id AND s.catalog_id=$5 AND ${browse ? claimableService : "TRUE"}
  ))`;
  const where = `(${visible}) AND (${searchMatch}) AND ($2='' OR c.status=$2) AND ($3::uuid IS NULL OR c.owner_id=$3) AND ($4::uuid IS NULL OR c.type_id=$4) AND ${serviceMatch} AND ($6='' OR cu.kind=$6) AND ($7='' OR ($7='overdue' AND c.due_at<(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND c.status IN ('PREPARING','PROCESSING','WAITING')) OR ($7='upcoming' AND c.due_at BETWEEN (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+3 AND c.status IN ('PREPARING','PROCESSING','WAITING'))) AND ($8::date IS NULL OR c.received_at>=$8) AND ($9::date IS NULL OR c.received_at<=$9) AND ($10='' OR c.stage ILIKE $10)`;
  // Always bind the actor parameter, including ALL scope.
  const hideArchived = f.status !== "ARCHIVED";
  const filterTasks =
    adminTaskView && (f.assignee || f.task_status || f.task_deadline);
  if (filterTasks) params.push(f.assignee || null, f.task_status, f.task_deadline);
  const taskMatch = filterTasks
    ? ` AND EXISTS (SELECT 1 FROM tasks t WHERE t.case_id=c.id
      AND ($13::uuid IS NULL OR t.assignee_id=$13) AND ($14='' OR t.status=$14)
      AND ($15='' OR (t.status IN ('WAITING','PROCESSING') AND (
        ($15='overdue' AND t.due_at<CURRENT_DATE) OR
        ($15='upcoming' AND t.due_at BETWEEN CURRENT_DATE AND CURRENT_DATE+3)))))`
    : "";
  const safeWhere = `${where} AND $11::uuid IS NOT NULL AND ($12::text IS NULL OR c.branch=$12)${hideArchived ? " AND c.status<>'ARCHIVED'" : ""}${taskMatch}`;
  const dateOrNameOrder =
    p.sort === "deadline"
      ? "c.due_at ASC"
      : p.sort === "name"
        ? "cu.name ASC"
        : `c.created_at ${p.sort === "oldest" ? "ASC" : "DESC"}`;
  const order =
    req.query.sort === undefined
      ? `CASE c.priority WHEN 'HIGH' THEN 0 WHEN 'FAST' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,${dateOrNameOrder}`
      : dateOrNameOrder;
  const finance =
    workList || has(req, "finance.read") || has(req, "cases.write")
      ? `,coalesce(c.total_price,(SELECT sum(price-discount) FROM case_services WHERE case_id=c.id),0)::text AS fee`
      : "";
  const servicesWithoutTasks =
    req.auth.scope === "ALL"
      ? `UNION ALL
       SELECT CASE WHEN s.status='COMPLETED' THEN 'COMPLETED' ELSE 'UNASSIGNED' END, false
       FROM case_services s
       WHERE s.case_id=c.id AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.service_id=s.id)`
      : "";
  const workListFields = `c.id,c.code,c.payment_code,c.company_name,c.branch,c.received_at,c.due_at,
      c.submission_due_at,c.status,c.stage,c.priority,c.quantity,c.stamp_type,c.time_slot,
      coalesce(c.created_by=$11,false) AS own_intake,
      ${createdByCoordinator} AS coordinator_intake,
      ${canEditEmployeeIntake(req)} AS can_archive,
      cu.phone AS customer_phone,cu.email AS customer_email,
      ${req.auth.scope === "ALL" ? "c.employee_notes" : "NULL"} AS employee_notes,
      CASE WHEN ${req.auth.scope === "ALL"} OR ${employeeCreatedCase}
        THEN c.notes ELSE c.employee_notes END AS notes`;
  const workListServices = workList
    ? `,(SELECT jsonb_agg(jsonb_build_object(
          'id',s.id,'name',s.name,
          'assignee_name',CASE WHEN cardinality(work.assignees)>1
            THEN 'Nhiều nhân viên' ELSE assignee.name END,
          'can_assign',(${has(req, "tasks.assign")} AND work.task_count=0
            AND s.status<>'COMPLETED' AND c.status IN ('PREPARING','PROCESSING','WAITING')),
          'selectable',(${has(req, "tasks.update") ? "TRUE" : "FALSE"} AND ${claimableService}),
          'can_report',(${employeeResults} AND
            (coalesce(work.reportable,false) OR ${claimableService})),
          'can_reopen',(${employeeResults} AND
            s.status<>'COMPLETED' AND (submission.case_id IS NULL OR submission.issue_id IS NOT NULL)
            AND coalesce(work.reopenable,false)),
          'withdrawable_issue_ids',CASE WHEN ${employeeResults}
            THEN incidents.own_ids ELSE '{}'::uuid[] END,
          'accepted',coalesce(work.accepted,false),
          'status',CASE
            WHEN submission_issue.status IN ('OPEN','IN_SUPPORT') OR incidents.has_open THEN 'ISSUE'
            WHEN s.status='COMPLETED'
              OR (submission.case_id IS NOT NULL AND submission.issue_id IS NULL)
              OR work.completed
            THEN 'COMPLETED'
            ELSE 'INCOMPLETE' END
        ) ORDER BY s.created_at,s.id)
        FROM case_services s
        CROSS JOIN LATERAL (
          SELECT count(*) AS task_count,bool_or(t.status='PROCESSING') AS accepted,
                 bool_and(t.status='COMPLETED') AS completed,
                 array_agg(DISTINCT t.assignee_id) FILTER (WHERE t.status<>'DECLINED') AS assignees,
                 bool_or(${reopenableTask("$11")}) AS reopenable,
                 bool_or(t.assignee_id=$11 AND t.status IN ('WAITING','PROCESSING')) AS reportable
          FROM tasks t WHERE t.service_id=s.id
        ) work
        CROSS JOIN LATERAL (
          SELECT count(*)>0 AS has_open,
                 coalesce(array_agg(issue.id ORDER BY issue.id)
                   FILTER (WHERE issue.author_id=$11 AND t.assignee_id=$11 AND t.status<>'DECLINED'),
                   '{}'::uuid[]) AS own_ids
          FROM tasks t JOIN task_issues issue ON issue.task_id=t.id
          WHERE t.service_id=s.id AND issue.status IN ('OPEN','IN_SUPPORT')
        ) incidents
        LEFT JOIN users assignee ON assignee.id=coalesce((work.assignees)[1],s.owner_id)
        LEFT JOIN case_submission_results submission ON s.name='Nộp hồ sơ'
          AND submission.case_id=c.id AND submission.scheduled_for=coalesce(c.submission_due_at,c.due_at)
        LEFT JOIN task_issues submission_issue ON submission_issue.id=submission.issue_id
        WHERE s.case_id=c.id) AS service_progress`
    : "";
  const rows = await query(
    `SELECT ${workList ? workListFields : "c.*"}${workListServices},
      cu.name AS customer_name,cu.kind,ct.name AS type_name,u.name AS owner_name,
      ${showIntakeUser ? "intake_user.name AS received_by_name," : ""}
      (SELECT string_agg(s.name,', ' ORDER BY s.name) FROM case_services s WHERE s.case_id=c.id AND ${browse ? claimableService : serviceResults || req.auth.scope === "ALL" ? "TRUE" : "EXISTS(SELECT 1 FROM tasks visible WHERE visible.service_id=s.id AND visible.assignee_id=$11)"}) AS services,
      (SELECT jsonb_build_object(
         'total_tasks', count(*) FILTER(WHERE is_task),
         'done_tasks', count(*) FILTER(WHERE is_task AND status='COMPLETED'),
         'waiting_tasks', count(*) FILTER(WHERE status='WAITING'),
         'declined_tasks', count(*) FILTER(WHERE status='DECLINED'),
         'unassigned_tasks', count(*) FILTER(WHERE status='UNASSIGNED'),
         'work_total', count(*),
         'work_done', count(*) FILTER(WHERE status='COMPLETED')
       ) FROM (
         SELECT t.status, true AS is_task FROM tasks t WHERE t.case_id=c.id AND ${taskScopeSQL(req, "t", 11)}
         ${servicesWithoutTasks}
       ) AS work) AS progress ${finance}
     FROM cases c
     LEFT JOIN customers cu ON cu.id=c.customer_id
     LEFT JOIN case_types ct ON ct.id=c.type_id
     JOIN users u ON u.id=c.owner_id
     ${showIntakeUser ? "LEFT JOIN users intake_user ON intake_user.id=c.created_by" : ""}
     WHERE ${safeWhere} ORDER BY ${order},c.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, p.limit, p.offset],
  );
  const total = await one(
    `SELECT count(*)::int AS total FROM cases c LEFT JOIN customers cu ON cu.id=c.customer_id WHERE ${safeWhere}`,
    params,
  );
  res.json({
    items: rows.map(({ progress, ...row }) => ({ ...row, ...progress })),
    total: total!.total,
    page: p.page,
    limit: p.limit,
  });
});
const companyName = z.string().trim().max(250).optional();
const caseQuantity = z.string().trim().max(100).nullish();
const caseTotalPrice = money.or(z.literal("").transform(() => null)).nullish();
const caseStampType = z
  .enum(["NORMAL", "APOSTILLE"])
  .or(z.literal("").transform(() => null))
  .nullish();
const submissionDueDate = date
  .or(z.literal("").transform(() => null))
  .nullish();
const caseEditFields = {
  due_at: date,
  quantity: caseQuantity,
  total_price: caseTotalPrice,
  stamp_type: caseStampType,
  submission_due_at: submissionDueDate,
  priority,
  notes: optional,
};
const caseAssignments = z
  .array(z.object({ catalog_id: uuid, assignee_id: uuid.nullable() }))
  .max(50)
  .refine(
    (items) =>
      new Set(items.map((item) => item.catalog_id)).size === items.length,
    "Mỗi công việc chỉ được chọn một lần",
  );
const caseSchema = z
  .object({
    branch: branchCode.default("HCM"),
    customer_id: uuid.nullish(),
    customer: customerSchema
      .pick({ name: true, phone: true, email: true })
      .optional(),
    type_id: uuid.optional(),
    type_name: text.optional(),
    company_id: uuid.optional(),
    company_name: companyName,
    owner_id: uuid,
    received_at: date,
    due_at: date,
    quantity: caseQuantity,
    total_price: caseTotalPrice,
    stamp_type: caseStampType,
    submission_due_at: submissionDueDate,
    priority: priority.default("NORMAL"),
    notes: optional,
    stage: z.string().trim().min(1).max(100).default("Tiếp nhận"),
    assignments: caseAssignments.default([]),
  })
  .refine((d) => Boolean(d.type_name) !== Boolean(d.type_id), {
    message: "Nhập loại hồ sơ hoặc cung cấp mã loại hồ sơ",
    path: ["type_name"],
  })
  .refine((d) => !(d.customer_id && d.customer), {
    message: "Chỉ cung cấp một khách hàng cho hồ sơ",
    path: ["customer"],
  })
  .refine((d) => !d.company_id || (d.customer && !d.company_name), {
    message: "Chọn một công ty cho thông tin khách hàng trong hồ sơ",
    path: ["company_id"],
  })
  .refine(
    (d) => d.due_at >= d.received_at,
    "Ngày trả dự kiến không được trước ngày tiếp nhận",
  );
async function validateCaseAssignments(
  db: DB,
  assignments: z.output<typeof caseAssignments>,
) {
  if (!assignments.length) return [];
  const catalog = await query<{
    id: string;
    name: string;
    default_price: string;
  }>(
    "SELECT id,name,default_price FROM service_catalog WHERE active AND id=ANY($1::uuid[]) ORDER BY id FOR SHARE",
    [assignments.map((item) => item.catalog_id)],
    db,
  );
  assert(
    catalog.length === assignments.length,
    "Có công việc không còn trong danh mục đang sử dụng",
    400,
  );
  const assigneeIds = [
    ...new Set(assignments.flatMap((item) => item.assignee_id ?? [])),
  ];
  if (assigneeIds.length) {
    const assignees = await query(
      `SELECT u.id FROM users u WHERE u.id=ANY($1::uuid[]) AND ${assignableEmployeeSQL}
       ORDER BY u.id FOR SHARE`,
      [assigneeIds],
      db,
    );
    assert(
      assignees.length === assigneeIds.length,
      "Có nhân viên không hoạt động hoặc không có quyền nhận việc",
      400,
    );
  }
  return catalog;
}
async function addCaseAssignments(
  db: DB,
  req: Request,
  dossier: {
    id: string;
    due_at: string;
    received_at: string;
    priority: z.infer<typeof priority>;
  },
  assignments: z.output<typeof caseAssignments>,
  catalog: Awaited<ReturnType<typeof validateCaseAssignments>>,
) {
  const catalogById = new Map(catalog.map((item) => [item.id, item]));
  for (const assignment of assignments) {
    const item = catalogById.get(assignment.catalog_id)!;
    const service = (await one(
      `INSERT INTO case_services(case_id,catalog_id,name,price,status,due_at,owner_id,self_assignable)
       VALUES($1,$2,$3,$4,'WAITING',$5,$6,$6::uuid IS NULL) RETURNING *`,
      [
        dossier.id,
        item.id,
        item.name,
        item.default_price,
        dossier.due_at,
        assignment.assignee_id,
      ],
      db,
    ))!;
    await audit(db, req, "ADD_SERVICE", "cases", dossier.id, null, service);
    if (assignment.assignee_id)
      await createTask(db, req, {
        case_id: dossier.id,
        service_id: service.id,
        title: item.name,
        description: "",
        assignee_id: assignment.assignee_id,
        start_at: dossier.received_at,
        due_at: dossier.due_at,
        priority: dossier.priority,
      });
  }
}
async function resolveCaseType(db: DB, name?: string, id?: string) {
  if (name) {
    await query(
      "INSERT INTO case_types(name) VALUES($1) ON CONFLICT (name) DO NOTHING",
      [name],
      db,
    );
  }
  const type = name
    ? await one<{ id: string }>(
        "SELECT id FROM case_types WHERE name=$1 AND active",
        [name],
        db,
      )
    : await one<{ id: string }>(
        "SELECT id FROM case_types WHERE id=$1 AND active",
        [id],
        db,
      );
  assert(type, "Loại hồ sơ đã ngừng sử dụng", 400);
  return type.id;
}
crm.post("/cases", async (req, res) => {
  const ownIntake = req.auth.adminLevel === 0 && has(req, "cases.intake");
  assert(
    ownIntake || has(req, "cases.write"),
    "Bạn không có quyền tạo hồ sơ",
    403,
  );
  const d = caseSchema.parse(req.body);
  if (ownIntake) {
    assert(
      d.owner_id === req.auth.id,
      "Hồ sơ phải đứng tên nhân viên tải lên",
      403,
    );
    assert(
      d.customer && !d.customer_id,
      "Hãy nhập thông tin khách hàng trong hồ sơ",
      400,
    );
  } else if (d.assignments.length)
    assert(
      has(req, "tasks.assign"),
      "Bạn không có quyền phân công nhân viên",
      403,
    );
  if (req.auth.adminLevel === 2)
    assert(
      d.assignments.length > 0,
      "Chọn ít nhất một công việc cho hồ sơ",
      400,
    );
  if (d.customer && !ownIntake)
    assert(
      has(req, "customers.write"),
      "Bạn không có quyền tạo khách hàng từ hồ sơ",
      403,
    );
  const result = await transaction(async (db) => {
    const catalog = await validateCaseAssignments(db, d.assignments);
    assert(
      !d.customer_id ||
        (await one(
          "SELECT id FROM customers WHERE id=$1 AND archived_at IS NULL FOR SHARE",
          [d.customer_id],
          db,
        )),
      "Khách hàng không hợp lệ",
      400,
    );
    assert(
      await one(
        "SELECT id FROM users WHERE id=$1 AND active",
        [d.owner_id],
        db,
      ),
      "Nhân viên không hoạt động",
      400,
    );
    const prefix = await one(
      "SELECT value FROM system_settings WHERE key='case_prefix'",
      [],
      db,
    );
    const typeId = await resolveCaseType(db, d.type_name, d.type_id);
    const customer = d.customer
      ? await resolveIntakeCustomer(
          db,
          req,
          d.customer,
          d.company_name || "",
          d.company_id,
        )
      : {
          customerId: d.customer_id ?? null,
          companyName: d.company_name || null,
        };
    const row = (await one(
      `INSERT INTO cases(code,customer_id,type_id,owner_id,received_at,due_at,priority,notes,stage,created_by,company_name,branch,quantity,submission_due_at,stamp_type,total_price)
       VALUES($1||'-'||lpad(nextval('case_code_seq')::text,5,'0'),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [
        prefix?.value || "HS",
        customer.customerId,
        typeId,
        d.owner_id,
        d.received_at,
        d.due_at,
        d.priority,
        d.notes,
        ownIntake ? "Tiếp nhận" : d.stage,
        req.auth.id,
        customer.companyName,
        d.branch,
        d.quantity || null,
        d.submission_due_at ?? null,
        d.stamp_type ?? null,
        d.total_price ?? null,
      ],
      db,
    ))!;
    await addCaseAssignments(db, req, row, d.assignments, catalog);
    await query(
      "INSERT INTO case_status_history(case_id,new_status,actor_id) VALUES($1,'PROCESSING',$2)",
      [row.id, req.auth.id],
      db,
    );
    await query(
      `INSERT INTO notifications(user_id,title,message,case_id)
       SELECT a.user_id,$1,$2,$3
       FROM admin_accounts a JOIN users u ON u.id=a.user_id
       WHERE a.level=2 AND u.active AND a.user_id<>$4`,
      [
        ownIntake ? "Nhân viên đã tải hồ sơ" : "Hồ sơ mới",
        `${row.code} · ${req.auth.name}`,
        row.id,
        req.auth.id,
      ],
      db,
    );
    await audit(db, req, "CREATE", "cases", row.id, null, row);
    return row;
  });
  res.status(201).json(result);
});
crm.post(
  "/cases/:id/services/:serviceId/assign",
  permit("tasks.assign"),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const serviceId = uuid.parse(req.params.serviceId);
    const { assignee_id } = z.object({ assignee_id: uuid }).parse(req.body);
    const task = await transaction(async (db) => {
      const dossier = await caseAccess(req, id, db, true);
      assert(openCaseStatuses.includes(dossier.status), "Hồ sơ đã đóng", 409);
      const service = await one(
        "SELECT * FROM case_services WHERE id=$1 AND case_id=$2 FOR UPDATE",
        [serviceId, id],
        db,
      );
      assert(service, "Dịch vụ không thuộc hồ sơ");
      const assigned = await one(
        "SELECT id FROM tasks WHERE service_id=$1 LIMIT 1",
        [serviceId],
        db,
      );
      assert(
        !assigned && service.status !== "COMPLETED",
        "Đầu việc đã được giao, đã có người nhận hoặc đã hoàn thành.",
        409,
      );
      const employee = await one(
        `SELECT u.id FROM users u WHERE u.id=$1 AND ${assignableEmployeeSQL} FOR SHARE`,
        [assignee_id],
        db,
      );
      assert(
        employee,
        "Vui lòng chọn nhân viên đang hoạt động và có quyền nhận việc",
        400,
      );

      const updated = await one(
        "UPDATE case_services SET owner_id=$1,self_assignable=false WHERE id=$2 RETURNING *",
        [assignee_id, serviceId],
        db,
      );
      await audit(
        db,
        req,
        "ASSIGN",
        "case_services",
        serviceId,
        service,
        updated,
      );
      return createTask(db, req, {
        case_id: id,
        service_id: serviceId,
        title: service.name,
        description: "",
        assignee_id,
        start_at: dossier.received_at,
        due_at: service.due_at ?? dossier.due_at,
        priority: dossier.priority,
      });
    });
    res.status(201).json(task);
  },
);
crm.get(
  "/cases/:id/work",
  permit("cases.read"),
  permit("tasks.read"),
  async (req, res) => {
    const id = uuid.parse(req.params.id);
    const dossier = await one(
      `SELECT c.id,c.code,c.company_name,c.due_at,c.submission_due_at,c.status,ct.name AS type_name,
       ${postedWorkVisible(2)} AS posted_work_visible,
       EXISTS(SELECT 1 FROM tasks t WHERE t.case_id=c.id AND t.assignee_id=$2 AND t.status<>'DECLINED') AS has_assignment
     FROM cases c LEFT JOIN case_types ct ON ct.id=c.type_id WHERE c.id=$1`,
      [id, req.auth.id],
    );
    assert(dossier, "Không tìm thấy hồ sơ");
    const open = openCaseStatuses.includes(dossier.status);
    assert(
      req.auth.scope === "ALL" ||
        (open && dossier.posted_work_visible) ||
        dossier.has_assignment,
      "Không có quyền truy cập hồ sơ",
      404,
    );
    const mayClaim =
      open &&
      dossier.posted_work_visible &&
      req.auth.adminLevel === 0 &&
      has(req, "tasks.update");
    const items =
      open && (req.auth.scope === "ALL" || dossier.posted_work_visible)
        ? await query(
            `SELECT s.id AS service_id,s.name AS service_name,
             coalesce(s.due_at,$2::date) AS due_at,$3::boolean AS selectable
           FROM case_services s WHERE s.case_id=$1 AND ${claimableService}
           ORDER BY s.name,s.created_at,s.id`,
            [id, dossier.due_at, mayClaim],
          )
        : [];
    const { posted_work_visible: _postedWorkVisible, ...visibleDossier } =
      dossier;
    res.json({ ...visibleDossier, items });
  },
);
crm.post(
  "/cases/:id/work/claim",
  permit("cases.read"),
  permit("tasks.update"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 0 && has(req, "tasks.read"),
      "Chỉ nhân viên được nhận việc",
      403,
    );
    const id = uuid.parse(req.params.id);
    const ids = z
      .array(uuid)
      .max(50)
      .transform((values) => [...new Set(values)])
      .default([]);
    const selection = z
      .object({ service_ids: ids, task_ids: ids })
      .refine(
        ({ service_ids, task_ids }) =>
          service_ids.length + task_ids.length >= 1 &&
          service_ids.length + task_ids.length <= 50,
        "Chọn từ 1 đến 50 đầu việc",
      )
      .parse(req.body);
    const taskIds = await transaction(async (db) => {
      // Task assignment and status changes also lock the dossier before writing.
      const dossier = await one(
        `SELECT c.*, ${postedWorkVisible(2)} AS posted_work_visible
         FROM cases c WHERE c.id=$1 FOR UPDATE OF c`,
        [id, req.auth.id],
        db,
      );
      assert(dossier, "Không tìm thấy hồ sơ");
      assert(openCaseStatuses.includes(dossier.status), "Hồ sơ đã đóng", 409);
      assert(
        !selection.service_ids.length || dossier.posted_work_visible,
        "Bạn chỉ có thể xử lý đầu việc được giao trong hồ sơ này",
        403,
      );
      const services = await query(
        `SELECT s.* FROM case_services s WHERE s.case_id=$1 AND s.id=ANY($2::uuid[])
       AND ${claimableService}
       ORDER BY s.id FOR UPDATE`,
        [id, selection.service_ids],
        db,
      );
      const assigned = await query(
        `SELECT t.* FROM tasks t WHERE t.case_id=$1 AND t.id=ANY($2::uuid[])
       AND t.assignee_id=$3 AND t.status='WAITING'
       AND NOT EXISTS(SELECT 1 FROM commission_records cr WHERE cr.task_id=t.id AND cr.status IN ('PENDING','APPROVED','PAID'))
       ORDER BY t.id FOR UPDATE`,
        [id, selection.task_ids, req.auth.id],
        db,
      );
      assert(
        services.length === selection.service_ids.length &&
          assigned.length === selection.task_ids.length,
        "Có đầu việc không còn chờ nhận. Vui lòng làm mới danh sách.",
        409,
      );
      const claimed: string[] = [];
      for (const service of services) {
        const updated = await one(
          "UPDATE case_services SET owner_id=$1,status='PROCESSING',self_assignable=false WHERE id=$2 RETURNING *",
          [req.auth.id, service.id],
          db,
        );
        await audit(
          db,
          req,
          "CLAIM",
          "case_services",
          service.id,
          service,
          updated,
        );
        const task = await createTask(
          db,
          req,
          {
            case_id: id,
            service_id: service.id,
            title: service.name,
            description: "",
            assignee_id: req.auth.id,
            start_at: dossier.received_at,
            due_at: service.due_at ?? dossier.due_at,
            priority: dossier.priority,
          },
          "PROCESSING",
        );
        claimed.push(task.id);
      }
      for (const task of assigned) {
        const updated = await one(
          "UPDATE tasks SET status='PROCESSING',updated_at=now() WHERE id=$1 RETURNING *",
          [task.id],
          db,
        );
        await query(
          "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,'WAITING','PROCESSING',$2)",
          [task.id, req.auth.id],
          db,
        );
        await audit(db, req, "CLAIM", "tasks", task.id, task, updated);
        claimed.push(task.id);
      }
      await query(
        "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,'Nhân viên đã nhận việc',$2,$3)",
        [
          dossier.owner_id,
          `${req.auth.name} đã nhận ${claimed.length} đầu việc trong hồ sơ ${dossier.code}.`,
          id,
        ],
        db,
      );
      return claimed;
    });
    res.json({ task_ids: taskIds });
  },
);
crm.post(
  "/cases/:caseId/services/:serviceId/result",
  permit("cases.read"),
  permit("tasks.read"),
  permit("tasks.update"),
  permit("tasks.report"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 0,
      "Chỉ nhân viên được ghi kết quả dịch vụ",
      403,
    );
    const { caseId, serviceId } = z
      .object({ caseId: uuid, serviceId: uuid })
      .parse(req.params);
    const result = z
      .discriminatedUnion("outcome", [
        z.strictObject({ outcome: z.literal("COMPLETED") }),
        z.strictObject({ outcome: z.literal("REOPEN") }),
        z.strictObject({
          outcome: z.literal("WITHDRAW_ISSUE"),
          issue_ids: z
            .array(uuid)
            .min(1)
            .transform((ids) => [...new Set(ids)]),
        }),
        z.strictObject({
          outcome: z.literal("ISSUE"),
          reason: z.string().trim().min(1, "Nhập nội dung sự cố").max(4000),
        }),
      ])
      .parse(req.body);
    await transaction(async (db) => {
      const dossier = await one(
        `SELECT c.*, ${postedWorkVisible(2)} AS posted_work_visible
         FROM cases c WHERE c.id=$1 FOR UPDATE OF c`,
        [caseId, req.auth.id],
        db,
      );
      assert(dossier, "Không tìm thấy hồ sơ", 404);
      const service = await one(
        `SELECT s.*,(${claimableService}) AS unassigned
         FROM case_services s WHERE s.case_id=$1 AND s.id=$2 FOR UPDATE OF s`,
        [caseId, serviceId],
        db,
      );
      assert(service, "Không tìm thấy dịch vụ", 404);
      const assigned = await query(
        `SELECT t.*,(${reopenableTask("$2")}) AS reopenable
         FROM tasks t WHERE t.service_id=$1 AND t.assignee_id=$2
         AND t.status<>'DECLINED' ORDER BY t.created_at,t.id FOR UPDATE OF t`,
        [serviceId, req.auth.id],
        db,
      );
      assert(
        (service.unassigned && dossier.posted_work_visible) || assigned.length,
        "Bạn không phụ trách dịch vụ này",
        403,
      );
      const active = assigned.filter((task) => task.status !== "COMPLETED");
      if (result.outcome === "COMPLETED" && assigned.length && !active.length)
        return;
      assert(openCaseStatuses.includes(dossier.status), "Hồ sơ đã đóng", 409);
      if (result.outcome === "WITHDRAW_ISSUE") {
        const issues = await query<{
          id: string;
          status: string;
          title: string;
        }>(
          `SELECT issue.id,issue.status,issue.title FROM task_issues issue
           JOIN tasks t ON t.id=issue.task_id
           WHERE issue.id=ANY($1::uuid[]) AND t.service_id=$2
             AND issue.author_id=$3 AND t.assignee_id=$3 AND t.status<>'DECLINED'
           ORDER BY issue.id FOR UPDATE OF issue`,
          [result.issue_ids, serviceId, req.auth.id],
          db,
        );
        assert(
          issues.length === result.issue_ids.length,
          "Bạn chỉ có thể rút sự cố do mình báo cho đầu việc mình phụ trách",
          403,
        );
        for (const issue of issues) {
          if (issue.status !== "RESOLVED")
            await withdrawTaskIssue(db, req, caseId, issue);
        }
        return;
      }
      assert(service.status !== "COMPLETED", "Dịch vụ đã hoàn thành", 409);
      const openIssue = await one(
        `SELECT issue.author_id,issue.description FROM task_issues issue
         LEFT JOIN tasks task ON task.id=issue.task_id
         LEFT JOIN case_submission_results submission ON submission.issue_id=issue.id
         WHERE issue.status IN ('OPEN','IN_SUPPORT')
           AND (task.service_id=$1 OR ($2::boolean AND submission.case_id=$3
             AND submission.scheduled_for=$4))
         LIMIT 1`,
        [
          serviceId,
          service.name === "Nộp hồ sơ",
          caseId,
          dossier.submission_due_at ?? dossier.due_at,
        ],
        db,
      );
      if (
        openIssue &&
        result.outcome === "ISSUE" &&
        openIssue.author_id === req.auth.id &&
        openIssue.description === result.reason
      )
        return;
      assert(!openIssue, "Dịch vụ đang có sự cố chờ xử lý", 409);

      if (result.outcome === "REOPEN") {
        if (service.name === "Nộp hồ sơ") {
          const submitted = await one(
            `SELECT 1 FROM case_submission_results
             WHERE case_id=$1 AND scheduled_for=$2 AND issue_id IS NULL`,
            [caseId, dossier.submission_due_at ?? dossier.due_at],
            db,
          );
          assert(!submitted, "Hồ sơ đã được xác nhận nộp", 409);
        }
        const completed = assigned.filter((task) => task.reopenable);
        if (!completed.length && active.length) return;
        assert(
          completed.length,
          "Không thể bỏ dấu hoàn thành của đầu việc này",
          409,
        );
        for (const task of completed) {
          const previous = await one(
            `SELECT progress FROM task_reports
             WHERE task_id=$1 AND status='PROCESSING' AND created_at>=coalesce((
               SELECT max(h.created_at) FROM task_status_history h
               WHERE h.task_id=$1 AND h.new_status='WAITING'
             ),'-infinity'::timestamptz)
             ORDER BY created_at DESC,id DESC LIMIT 1`,
            [task.id],
            db,
          );
          await recordTaskReport(db, req, task, {
            progress: Math.min(previous?.progress ?? 0, 99),
            status: "PROCESSING",
            content: "Đã bỏ đánh dấu hoàn thành và mở lại đầu việc.",
            blockers: "",
          });
        }
        return;
      }

      if (service.unassigned) {
        const updated = await one(
          `UPDATE case_services SET owner_id=$1,status='PROCESSING',self_assignable=false
           WHERE id=$2 RETURNING *`,
          [req.auth.id, serviceId],
          db,
        );
        await audit(
          db,
          req,
          "CLAIM",
          "case_services",
          serviceId,
          service,
          updated,
        );
        active.push(
          await createTask(
            db,
            req,
            {
              case_id: caseId,
              service_id: serviceId,
              title: service.name,
              description: "",
              assignee_id: req.auth.id,
              start_at: dossier.received_at,
              due_at: service.due_at ?? dossier.due_at,
              priority: dossier.priority,
            },
            "PROCESSING",
          ),
        );
      }
      assert(active.length, "Dịch vụ đã hoàn thành", 409);
      if (result.outcome === "COMPLETED") {
        for (const task of active) {
          await recordTaskReport(db, req, task, {
            progress: 100,
            status: "COMPLETED",
            content: "Đã hoàn thành công việc.",
            blockers: "",
          });
        }
        return;
      }
      const task = active[0];
      if (task.status === "WAITING") {
        assert(
          !(await one(
            "SELECT id FROM commission_records WHERE task_id=$1 AND status IN ('PENDING','APPROVED','PAID') LIMIT 1",
            [task.id],
            db,
          )),
          "Đầu việc đã phát sinh hoa hồng được khóa trạng thái",
          409,
        );
        await query(
          "UPDATE tasks SET status='PROCESSING',updated_at=now() WHERE id=$1",
          [task.id],
          db,
        );
        await query(
          "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,'WAITING','PROCESSING',$2)",
          [task.id, req.auth.id],
          db,
        );
      }
      await recordTaskIssue(db, req, task, {
        title: `Sự cố: ${service.name}`.slice(0, 160),
        description: result.reason,
        support_needed: "",
      });
    });
    res.json({ ok: true });
  },
);
crm.get(
  "/cases/submission-calendar",
  permit("cases.read"),
  async (req, res) => {
    const { month, branch } = z
      .object({
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .refine((value) => !value.startsWith("0000")),
        branch: branchCode.optional(),
      })
      .parse(req.query);
    const visibleCases = `($2::text IS NULL OR c.branch=$2) AND $3::uuid IS NOT NULL AND ${scopeSQL(req, "c", 3)}`;
    const calendarParams = [`${month}-01`, branch ?? null, req.auth.id];
    const items = await query(
      `WITH calendar_dates AS (
       SELECT id AS case_id,coalesce(submission_due_at,due_at) AS due_at FROM cases
       WHERE coalesce(submission_due_at,due_at) >= $1::date AND coalesce(submission_due_at,due_at) < ($1::date + interval '1 month')
         AND status NOT IN ('CANCELLED','ARCHIVED')
       UNION
       SELECT case_id,scheduled_for FROM case_submission_results
       WHERE scheduled_for >= $1::date AND scheduled_for < ($1::date + interval '1 month')
     )
     SELECT c.id,c.code,plan.due_at,c.status,c.time_slot,cu.name AS customer_name,c.company_name,ct.name AS type_name,u.name AS owner_name,
       submitter.id AS submission_owner_id,submitter.name AS submission_owner_name,
       CASE WHEN result.issue_id IS NOT NULL THEN 'FAILED'
            WHEN result.case_id IS NOT NULL THEN 'SUBMITTED' END AS submission_result,
       result.issue_id AS submission_issue_id,issue.description AS submission_reason,result.rescheduled_for
     FROM calendar_dates plan
     JOIN cases c ON c.id=plan.case_id
     LEFT JOIN case_submission_results result ON result.case_id=c.id AND result.scheduled_for=plan.due_at
     LEFT JOIN task_issues issue ON issue.id=result.issue_id AND $4::boolean
       AND ($5::boolean OR issue.author_id=$3)
     LEFT JOIN customers cu ON cu.id=c.customer_id LEFT JOIN case_types ct ON ct.id=c.type_id
     JOIN users u ON u.id=c.owner_id
     LEFT JOIN LATERAL (
       SELECT coalesce(t.assignee_id,s.owner_id) AS user_id
       FROM case_services s LEFT JOIN tasks t ON t.service_id=s.id
       WHERE s.case_id=c.id AND s.name='Nộp hồ sơ'
         AND t.status IS DISTINCT FROM 'DECLINED' AND coalesce(t.assignee_id,s.owner_id) IS NOT NULL
       ORDER BY (t.id IS NOT NULL) DESC,t.updated_at DESC NULLS LAST,s.created_at DESC,s.id,t.id
       LIMIT 1
     ) submission_assignment ON true
     JOIN users submitter ON submitter.id=coalesce(submission_assignment.user_id,c.owner_id)
     WHERE ${visibleCases}
     ORDER BY plan.due_at,c.code,c.id`,
      [
        ...calendarParams,
        has(req, "task_reports.read"),
        req.auth.adminLevel > 0,
      ],
    );
    const next = items.length
      ? null
      : await one<{ next_scheduled_for: string | null }>(
          `SELECT min(coalesce(c.submission_due_at,c.due_at)) AS next_scheduled_for
           FROM cases c
           WHERE coalesce(c.submission_due_at,c.due_at) >= ($1::date + interval '1 month')
             AND c.status NOT IN ('CANCELLED','ARCHIVED') AND ${visibleCases}`,
          calendarParams,
        );
    res.json({
      month,
      branch: branch ?? null,
      items,
      next_scheduled_for: next?.next_scheduled_for ?? null,
    });
  },
);
crm.post("/cases/:id/submission-result", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const result = z
    .discriminatedUnion("outcome", [
      z.object({ scheduled_for: date, outcome: z.literal("SUBMITTED") }),
      z.object({
        scheduled_for: date,
        outcome: z.literal("FAILED"),
        reason: z.string().trim().min(1, "Nhập lý do chưa nộp được").max(4000),
      }),
    ])
    .parse(req.body);
  const failed = result.outcome === "FAILED";
  if (failed) {
    assert(
      req.auth.adminLevel === 0 && has(req, "tasks.report"),
      "Nhân viên phụ trách hồ sơ gửi lý do chưa nộp được",
      403,
    );
  } else {
    assert(
      req.auth.adminLevel > 0 && has(req, "cases.write"),
      "Chỉ Admin được xác nhận hồ sơ đã nộp",
      403,
    );
  }
  const recorded = await transaction(async (db) => {
    const dossier = await caseAccess(req, id, db, true);
    if (failed)
      assert(
        await one(
          `SELECT 1 FROM cases c WHERE c.id=$1 AND ${caseAssignmentSQL("c", 2)}`,
          [id, req.auth.id],
          db,
        ),
        "Hãy báo kết quả nộp hồ sơ được giao",
        403,
      );
    const existing = await one(
      "SELECT * FROM case_submission_results WHERE case_id=$1 AND scheduled_for=$2",
      [id, result.scheduled_for],
      db,
    );
    if (existing) {
      assert(
        Boolean(existing.issue_id) === failed &&
          (!failed || existing.recorded_by === req.auth.id),
        "Kết quả nộp hồ sơ đã được xác nhận",
        409,
      );
      return existing;
    }
    assert(
      (dossier.submission_due_at ?? dossier.due_at) === result.scheduled_for &&
        !["CANCELLED", "ARCHIVED"].includes(dossier.status),
      "Lịch nộp đã thay đổi. Hãy tải lại lịch.",
      409,
    );
    const businessDay = (await one("SELECT CURRENT_DATE AS today", [], db))!
      .today;
    assert(
      result.scheduled_for < businessDay,
      "Chỉ xác nhận sau ngày hẹn nộp",
      400,
    );
    let issueId: string | null = null;
    if (result.outcome === "FAILED") {
      const issue = (await one(
        `INSERT INTO task_issues(case_id,author_id,title,description)
           VALUES($1,$2,$3,$4) RETURNING id`,
        [id, req.auth.id, `Chưa nộp được hồ sơ ${dossier.code}`, result.reason],
        db,
      ))!;
      issueId = issue.id;
      await query(
        `INSERT INTO notifications(user_id,title,message,case_id,task_issue_id)
           SELECT a.user_id,'Hồ sơ chưa nộp được',$1,$2,$3
           FROM admin_accounts a JOIN users u ON u.id=a.user_id
           WHERE a.level=2 AND u.active`,
        [dossier.code, id, issueId],
        db,
      );
    }
    const row = (await one(
      `INSERT INTO case_submission_results(case_id,scheduled_for,recorded_by,issue_id)
         VALUES($1,$2,$3,$4) RETURNING *`,
      [id, result.scheduled_for, req.auth.id, issueId],
      db,
    ))!;
    await audit(db, req, "RECORD_SUBMISSION_RESULT", "cases", id, null, row);
    return row;
  });
  res.json(recorded);
});
crm.get(
  "/cases/submissions-to-report",
  permit("tasks.report"),
  async (req, res) => {
    assert(req.auth.adminLevel === 0, "Danh sách này dành cho nhân viên", 403);
    const page = paging(req);
    const { case_id } = z.object({ case_id: uuid.optional() }).parse(req.query);
    const values = [req.auth.id, case_id ?? null];
    const scheduled = "coalesce(c.submission_due_at,c.due_at)";
    const eligible = `FROM cases c
      LEFT JOIN customers cu ON cu.id=c.customer_id
      WHERE ${caseAssignmentSQL()} AND ($2::uuid IS NULL OR c.id=$2)
        AND ${scheduled}<CURRENT_DATE AND c.status NOT IN ('CANCELLED','ARCHIVED')
        AND NOT EXISTS (
          SELECT 1 FROM case_submission_results r WHERE r.case_id=c.id AND r.scheduled_for=${scheduled}
        )`;
    const items = await query(
      `SELECT c.id,c.code,c.payment_code,${scheduled} AS due_at,cu.name AS customer_name,c.company_name ${eligible}
       ORDER BY due_at DESC,c.code,c.id LIMIT $3 OFFSET $4`,
      [...values, page.limit, page.offset],
    );
    const total = await one(
      `SELECT count(*)::int AS total ${eligible}`,
      values,
    );
    res.json({ items, total: total!.total });
  },
);
crm.get("/cases/:id", permit("cases.read"), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await caseAccess(req, id);
  const row = await one(
    `SELECT c.*,cu.name AS customer_name,cu.kind,ct.name AS type_name,u.name AS owner_name,
            ${createdByCoordinator} AS coordinator_intake
     FROM cases c LEFT JOIN customers cu ON cu.id=c.customer_id
     LEFT JOIN case_types ct ON ct.id=c.type_id JOIN users u ON u.id=c.owner_id WHERE c.id=$1`,
    [id],
  );
  const financial = has(req, "finance.read"),
    quotes = financial || has(req, "cases.write");
  const actor = [id, ...(req.auth.scope === "ALL" ? [] : [req.auth.id])];
  const services = await query(
    `SELECT s.id,s.case_id,s.catalog_id,s.name,s.status,s.due_at,s.owner_id${quotes ? ",s.price,s.discount" : ""}${financial ? ",s.cost" : ""} FROM case_services s WHERE case_id=$1 AND ${req.auth.scope === "ALL" ? "TRUE" : "EXISTS(SELECT 1 FROM tasks own WHERE own.service_id=s.id AND own.assignee_id=$2)"} ORDER BY s.created_at`,
    actor,
  );
  const tasks = await query(
    `SELECT t.*,u.name AS assignee_name,cs.name AS service_name,(SELECT count(*)::int FROM task_reports tr WHERE tr.task_id=t.id) AS report_count,${taskProgressSQL} AS progress FROM tasks t JOIN users u ON u.id=t.assignee_id JOIN case_services cs ON cs.id=t.service_id WHERE t.case_id=$1 AND ${taskScopeSQL(req, "t", 2)} ORDER BY t.due_at`,
    actor,
  );
  const history = await query(
    "SELECT h.*,u.name AS actor_name FROM case_status_history h LEFT JOIN users u ON u.id=h.actor_id WHERE case_id=$1 ORDER BY created_at DESC",
    [id],
  );
  const attachments = has(req, "files.read")
    ? await query(
        `SELECT a.id,a.name,a.category,a.status,a.size,a.mime,a.version,a.document_key,a.created_at,a.uploaded_by,a.task_id,a.service_id FROM attachments a WHERE a.case_id=$1 AND ${req.auth.scope === "ALL" ? "TRUE" : "((a.task_id IS NULL AND a.service_id IS NULL) OR EXISTS(SELECT 1 FROM tasks t WHERE t.case_id=a.case_id AND t.assignee_id=$2 AND (a.task_id IS NULL OR t.id=a.task_id) AND (a.service_id IS NULL OR t.service_id=a.service_id)))"} ORDER BY a.created_at DESC`,
        actor,
      )
    : [];
  res.json({ ...row, services, tasks, history, attachments });
});
crm.get("/cases/:id/intake", async (req, res) => {
  assert(canEditEmployeeIntake(req), "Bạn không có quyền sửa hồ sơ", 403);
  const id = uuid.parse(req.params.id);
  const data = await transaction(async (db) => {
    const { dossier, ownIntake } = await employeeIntakeCase(req, id, db);
    const intake = await one(
      `SELECT c.id,c.code,cu.name AS customer_name,cu.phone AS customer_phone,
              cu.email AS customer_email,ct.name AS type_name,c.company_name,
              company.id AS company_id,
              c.branch,c.quantity,c.total_price,c.received_at,c.due_at,c.submission_due_at,
              c.priority,c.stamp_type,CASE WHEN $2::boolean THEN c.notes END AS notes
       FROM cases c LEFT JOIN customers cu ON cu.id=c.customer_id
       LEFT JOIN case_types ct ON ct.id=c.type_id
       LEFT JOIN LATERAL (
         SELECT co.id FROM customers co
         WHERE co.kind='BUSINESS' AND co.archived_at IS NULL AND lower(co.name)=lower(c.company_name)
         ORDER BY (co.id=cu.company_id) DESC NULLS LAST,co.id LIMIT 1
       ) company ON TRUE WHERE c.id=$1`,
      [dossier.id, ownIntake],
      db,
    );
    const services = await intakeServiceRows(db, id);
    return { ...intake, own_intake: ownIntake, services };
  });
  res.json(data);
});

async function updateCaseField(
  req: Request,
  id: string,
  field: "notes" | "payment_code" | "time_slot",
  value: string | null,
  previous: string | null,
) {
  const managesCase = req.auth.scope === "ALL" && has(req, "cases.write");
  assert(
    managesCase || canEditEmployeeIntake(req),
    "Bạn không có quyền chỉnh sửa hồ sơ",
    403,
  );
  await transaction(async (db) => {
    const dossier = await one(
      `SELECT c.status,c.code,c.payment_code,c.notes,c.employee_notes,c.time_slot,
              (${employeeCreatedCase}) AS employee_created
       FROM cases c WHERE c.id=$1 FOR UPDATE OF c`,
      [id],
      db,
    );
    assert(dossier, "Không tìm thấy hồ sơ", 404);
    const accessible = await one(
      `SELECT c.id FROM cases c WHERE c.id=$1 AND
       ($4::boolean OR ${postedWorkVisible(2)}) AND
       (${scopeSQL(req, "c", 2)} OR ($3::boolean AND ${availableWorkCases}))`,
      [id, req.auth.id, has(req, "tasks.read"), managesCase],
      db,
    );
    assert(accessible, "Không tìm thấy hồ sơ", 404);
    assert(openCaseStatuses.includes(dossier.status), "Hồ sơ đã đóng", 409);
    const column =
      field === "notes" && !managesCase && !dossier.employee_created
        ? "employee_notes"
        : field;
    const current =
      field === "time_slot"
        ? dossier.time_slot
        : (dossier[column] ?? (field === "payment_code" ? dossier.code : ""));
    if (current === value) return;
    assert(
      current === previous,
      "Nội dung đã được cập nhật ở nơi khác. Hãy tải lại danh sách trước khi lưu.",
      409,
    );
    await query(
      `UPDATE cases SET ${column}=$1,updated_at=now() WHERE id=$2`,
      [value, id],
      db,
    );
    await audit(
      db,
      req,
      "UPDATE",
      "cases",
      id,
      { [column]: current },
      {
        [column]: value,
      },
    );
  });
}

crm.patch("/cases/:id/notes", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { notes, previous_notes } = z
    .strictObject({
      notes: z.string().trim().max(3000),
      previous_notes: z.string(),
    })
    .parse(req.body);
  await updateCaseField(req, id, "notes", notes, previous_notes);
  res.json({ notes });
});

crm.patch("/cases/:id/payment-code", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const { payment_code, previous_payment_code } = z
    .strictObject({
      payment_code: z.string().trim().max(255),
      previous_payment_code: z.string(),
    })
    .parse(req.body);
  await updateCaseField(
    req,
    id,
    "payment_code",
    payment_code,
    previous_payment_code,
  );
  res.json({ payment_code });
});

crm.patch("/cases/:id/time-slot", async (req, res) => {
  const id = uuid.parse(req.params.id);
  const slot = z.enum(["AM", "PM"]).nullable();
  const { time_slot, previous_time_slot } = z
    .strictObject({ time_slot: slot, previous_time_slot: slot })
    .parse(req.body);
  await updateCaseField(req, id, "time_slot", time_slot, previous_time_slot);
  res.json({ time_slot });
});

crm.patch("/cases/:id", async (req, res) => {
  const employeeIntake = canEditEmployeeIntake(req);
  assert(
    employeeIntake || has(req, "cases.write"),
    "Bạn không có quyền sửa hồ sơ",
    403,
  );
  const id = uuid.parse(req.params.id);
  const adminEdit = employeeIntake
    ? null
    : z
        .object({
          ...caseEditFields,
          branch: branchCode.optional(),
          owner_id: uuid,
          stage: z.string().trim().min(1).max(100),
          company_name: companyName,
        })
        .parse(req.body);
  const employeeEdit = employeeIntake
    ? z
        .strictObject({
          ...caseEditFields,
          type_name: text,
          branch: branchCode.optional(),
          received_at: date.optional(),
          customer: customerSchema
            .pick({ name: true, phone: true, email: true })
            .optional(),
          company_id: uuid.nullable().optional(),
          assignments: caseAssignments.optional(),
          service_changes: serviceChanges.optional(),
          notes: z.string().trim().max(3000).optional(),
        })
        .parse(req.body)
    : null;
  const d = (adminEdit ?? employeeEdit)!;
  if (adminEdit?.branch)
    assert(
      req.auth.adminLevel === 1,
      "Chỉ Admin tổng được chuyển chi nhánh của hồ sơ",
      403,
    );
  const result = await transaction(async (db) => {
    const employeeCase = employeeEdit
      ? await employeeIntakeCase(req, id, db, true)
      : null;
    const before =
      employeeCase?.dossier ?? (await caseAccess(req, id, db, true));
    const sharedEdit = employeeCase?.ownIntake === false;
    if (sharedEdit)
      assert(
        employeeEdit?.notes === undefined,
        "Ghi chú nội bộ do Admin quản lý",
        403,
      );
    const receivedAt = employeeEdit?.received_at ?? before.received_at;
    assert(
      d.due_at >= receivedAt,
      "Ngày trả dự kiến không được trước ngày tiếp nhận",
      400,
    );
    const quantity =
      d.quantity === undefined ? before.quantity : d.quantity || null;
    const totalPrice =
      d.total_price === undefined ? before.total_price : d.total_price;
    const stampType =
      d.stamp_type === undefined ? before.stamp_type : d.stamp_type;
    const submissionDueAt =
      d.submission_due_at === undefined
        ? before.submission_due_at
        : d.submission_due_at;
    const previousSchedule = before.submission_due_at ?? before.due_at;
    const nextSchedule = submissionDueAt ?? d.due_at;
    if (nextSchedule !== previousSchedule) {
      const result = await one(
        `SELECT scheduled_for FROM case_submission_results WHERE case_id=$1
         AND (scheduled_for=$2 OR (scheduled_for=$3 AND issue_id IS NOT NULL AND rescheduled_for IS NULL))`,
        [id, nextSchedule, previousSchedule],
        db,
      );
      assert(
        !result,
        result?.scheduled_for === nextSchedule
          ? "Ngày này đã có kết quả nộp hồ sơ"
          : "Hãy hẹn ngày nộp mới trong Trục trặc công việc",
        409,
      );
    }
    if (adminEdit)
      assert(
        await one(
          "SELECT id FROM users WHERE id=$1 AND active",
          [adminEdit.owner_id],
          db,
        ),
        "Nhân viên không hoạt động",
        400,
      );
    const currentType = employeeEdit
      ? await one<{ name: string }>(
          "SELECT name FROM case_types WHERE id=$1",
          [before.type_id],
          db,
        )
      : null;
    const typeId =
      employeeEdit && employeeEdit.type_name !== currentType?.name
        ? await resolveCaseType(db, employeeEdit.type_name)
        : before.type_id;
    const customer = employeeEdit
      ? await editIntakeCustomer(
          db,
          req,
          before,
          employeeEdit.customer,
          employeeEdit.company_id,
        )
      : {
          customerId: before.customer_id,
          companyName: adminEdit?.company_name ?? before.company_name,
        };
    const dossier = {
      id,
      received_at: receivedAt,
      due_at: d.due_at,
      priority: d.priority,
    };
    if (employeeEdit?.service_changes?.length)
      await editIntakeServices(db, req, dossier, employeeEdit.service_changes);
    if (employeeEdit?.assignments?.length) {
      assert(
        !(await one(
          "SELECT 1 FROM case_services WHERE case_id=$1 AND catalog_id=ANY($2::uuid[])",
          [id, employeeEdit.assignments.map(({ catalog_id }) => catalog_id)],
          db,
        )),
        "Dịch vụ đã có trong hồ sơ. Hãy mở lại biểu mẫu.",
        409,
      );
      const catalog = await validateCaseAssignments(
        db,
        employeeEdit.assignments,
      );
      await addCaseAssignments(
        db,
        req,
        dossier,
        employeeEdit.assignments,
        catalog,
      );
    }
    if (receivedAt !== before.received_at)
      await query(
        `UPDATE case_services s SET due_at=$2 WHERE s.case_id=$1 AND s.due_at<$3 AND ${claimableService}`,
        [id, d.due_at, receivedAt],
        db,
      );
    const row = await one(
      `UPDATE cases SET owner_id=$1,due_at=$2,stage=$3,priority=$4,notes=$5,
       company_name=NULLIF($6,''),branch=coalesce($7,branch),
       quantity=$8,submission_due_at=$9,stamp_type=$10,type_id=$11,
       received_at=$12,customer_id=$13,total_price=$14,updated_at=now() WHERE id=$15 RETURNING *`,
      [
        adminEdit?.owner_id ?? before.owner_id,
        d.due_at,
        adminEdit?.stage ?? before.stage,
        d.priority,
        d.notes ?? before.notes,
        customer.companyName,
        employeeEdit?.branch ?? adminEdit?.branch ?? null,
        quantity,
        submissionDueAt,
        stampType,
        typeId,
        receivedAt,
        customer.customerId,
        totalPrice,
        id,
      ],
      db,
    );
    await audit(db, req, "UPDATE", "cases", id, before, row);
    return sharedEdit ? { id } : row;
  });
  res.json(result);
});
const caseStatusChange = z.object({
  status: z.enum([
    "PREPARING",
    "PROCESSING",
    "WAITING",
    "COMPLETED",
    "CANCELLED",
    "ARCHIVED",
  ]),
  reason: text,
});

async function recordCaseStatus(
  db: DB,
  req: Request,
  dossier: { id: string; status: string },
  change: z.infer<typeof caseStatusChange>,
) {
  await query(
    `UPDATE cases SET status=$1,close_reason=$2,returned_at=CASE
       WHEN $1='ARCHIVED' THEN returned_at
       WHEN $1='COMPLETED' AND status='ARCHIVED' THEN coalesce(returned_at,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
       WHEN $1='COMPLETED' THEN (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
       ELSE NULL END,updated_at=now() WHERE id=$3`,
    [change.status, change.reason, dossier.id],
    db,
  );
  await query(
    "INSERT INTO case_status_history(case_id,old_status,new_status,reason,actor_id) VALUES($1,$2,$3,$4,$5)",
    [dossier.id, dossier.status, change.status, change.reason, req.auth.id],
    db,
  );
  await audit(
    db,
    req,
    "STATUS",
    "cases",
    dossier.id,
    { status: dossier.status },
    change,
  );
}

crm.post("/cases/:id/archive", async (req, res) => {
  const managesCases = req.auth.scope === "ALL" && has(req, "cases.write");
  assert(
    managesCases || canEditEmployeeIntake(req),
    "Bạn không có quyền xóa hồ sơ",
    403,
  );
  const id = uuid.parse(req.params.id);
  await transaction(async (db) => {
    const dossier = await one(
      "SELECT id,status FROM cases WHERE id=$1 FOR UPDATE",
      [id],
      db,
    );
    assert(dossier, "Không tìm thấy hồ sơ", 404);
    if (!managesCases) {
      const access = await one(
        `SELECT (${scopeSQL(req, "c", 2)}
        OR ($3::boolean AND ${availableWorkCases})
        OR (c.status='ARCHIVED' AND EXISTS (
          SELECT 1 FROM case_status_history h WHERE h.case_id=c.id
          AND h.new_status='ARCHIVED' AND h.actor_id=$2
        ))) AS visible FROM cases c WHERE c.id=$1 AND ${postedWorkVisible(2)}`,
        [id, req.auth.id, has(req, "tasks.read")],
        db,
      );
      assert(access?.visible, "Không tìm thấy hồ sơ", 404);
    }
    if (dossier.status === "ARCHIVED") return;
    assert(
      managesCases || openCaseStatuses.includes(dossier.status),
      "Hồ sơ đã đóng",
      409,
    );
    await recordCaseStatus(db, req, dossier, {
      status: "ARCHIVED",
      reason: "Chuyển vào lưu trữ từ danh sách hồ sơ",
    });
  });
  res.json({ ok: true });
});

crm.post("/cases/:id/status", permit("cases.write"), async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = caseStatusChange.parse(req.body);
  await transaction(async (db) => {
    const before = await caseAccess(req, id, db, true);
    if (d.status === "COMPLETED")
      assert(
        !(await one(
          "SELECT id FROM tasks WHERE case_id=$1 AND status<>'COMPLETED' LIMIT 1",
          [id],
          db,
        )),
        "Còn đầu việc chưa hoàn thành",
        409,
      );
    await recordCaseStatus(db, req, before, d);
  });
  res.json({ ok: true });
});
crm.post("/cases/:id/services", permit("cases.write"), async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        catalog_id: uuid,
        price: money,
        discount: money.default("0"),
        due_at: date,
        owner_id: uuid,
      })
      .parse(req.body);
  assert(
    BigInt(d.discount) <= BigInt(d.price),
    "Giảm giá vượt phí dịch vụ",
    400,
  );
  const result = await transaction(async (db) => {
    const c = await caseAccess(req, id, db, true);
    assert(
      !["CANCELLED", "ARCHIVED", "COMPLETED"].includes(c.status),
      "Hồ sơ đã đóng",
      409,
    );
    assert(
      await one(
        "SELECT id FROM users WHERE id=$1 AND active",
        [d.owner_id],
        db,
      ),
      "Nhân viên không hoạt động",
      400,
    );
    const catalog = await one(
      "SELECT * FROM service_catalog WHERE id=$1 AND active",
      [d.catalog_id],
      db,
    );
    assert(catalog, "Dịch vụ không hoạt động", 400);
    const row = await one(
      "INSERT INTO case_services(case_id,catalog_id,name,price,discount,due_at,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [
        id,
        d.catalog_id,
        catalog.name,
        d.price,
        d.discount,
        d.due_at,
        d.owner_id,
      ],
      db,
    );
    await audit(db, req, "ADD_SERVICE", "cases", id, null, row);
    return row;
  });
  res.status(201).json(result);
});
