import { Router } from "express";
import { z } from "zod";
import { query, one, transaction } from "../../infrastructure/database.js";
import { assert, uuid, text, money, date, paging } from "../../core/http.js";
import { branchCode } from "../../core/branches.js";
import { employeePermissions } from "../../core/workflow-permissions.js";
import { permit, passwordHash } from "../../core/auth.js";
import { audit } from "../../core/audit.js";
import {
  isRoot,
  rootOnly,
  validateAccountRoles,
  managementPermissions,
  validEmployeePermissions,
} from "../../core/admin-levels.js";
export const admin = Router();
admin.get("/audit", permit("audit.read"), async (req, res) => {
  const p = paging(req);
  const where =
    "(a.entity ILIKE $1 OR a.action ILIKE $1 OR a.entity_id ILIKE $1)";
  res.json({
    items: await query(
      `SELECT a.*,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE ${where} ORDER BY a.id DESC LIMIT $2 OFFSET $3`,
      [`%${p.q}%`, p.limit, p.offset],
    ),
    total: (await one(
      `SELECT count(*)::int AS total FROM audit_logs a WHERE ${where}`,
      [`%${p.q}%`],
    ))!.total,
  });
});
admin.use("/admin", permit("admin.manage"));
admin.get("/admin/users", async (req, res) => {
  const users = await query(
    "SELECT u.id,u.name,u.email,u.active,u.created_at,e.code,e.department,e.position,e.branch,coalesce(aa.level,0) AS admin_level,coalesce((SELECT json_agg(r.id) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id),'[]') AS role_ids,coalesce((SELECT string_agg(r.name,', ') FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id),'') AS roles FROM users u LEFT JOIN employees e ON e.user_id=u.id LEFT JOIN admin_accounts aa ON aa.user_id=u.id ORDER BY aa.level NULLS LAST,u.name",
  );
  res.json(
    users.map((u) => ({
      ...u,
      can_manage: isRoot(req) || u.admin_level === 0,
    })),
  );
});
const account = z.object({
  name: text,
  email: z.email().transform((v) => v.toLowerCase()),
  password: z.string().min(12).max(128),
  role_ids: z.array(uuid).min(1).optional(),
  branch: branchCode.optional(),
  department: z.string().max(100).default(""),
  position: z.string().max(100).default(""),
  phone: z.string().max(30).default(""),
});
admin.post("/admin/users", async (req, res) => {
  const d = account.parse(req.body);
  const hashed = await passwordHash(d.password);
  const row = await transaction(async (db) => {
    await query(
      "SELECT pg_advisory_xact_lock(hashtext('kun-admin-roles'))",
      [],
      db,
    );
    let roleIds = d.role_ids;
    if (!roleIds) {
      const workerRole = await one<{ id: string }>(
        "SELECT id FROM roles WHERE name='Nhân viên xử lý' AND admin_level=0",
        [],
        db,
      );
      assert(workerRole, "Không tìm thấy quyền mặc định cho nhân viên", 409);
      roleIds = [workerRole.id];
    }
    const isAdministrator = await validateAccountRoles(req, roleIds, db);
    assert(isAdministrator || d.branch, "Chọn chi nhánh cho nhân viên", 400);
    const u = await one(
      "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email,active",
      [d.name, d.email, hashed],
      db,
    );
    for (const r of roleIds)
      await query("INSERT INTO user_roles VALUES($1,$2)", [u!.id, r], db);
    await query(
      "INSERT INTO employees(user_id,code,name,phone,department,position,branch) VALUES($1::uuid,'NV-'||upper(substr($1::text,1,8)),$2,$3,$4,$5,$6)",
      [u!.id, d.name, d.phone, d.department, d.position, d.branch ?? null],
      db,
    );
    await audit(db, req, "CREATE_ACCOUNT", "users", u!.id, null, {
      ...u,
      role_ids: roleIds,
      branch: d.branch ?? null,
    });
    return { ...u, branch: d.branch ?? null };
  });
  res.status(201).json(row);
});
admin.patch("/admin/users/:id", async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        active: z.boolean(),
        role_ids: z.array(uuid).min(1).optional(),
        name: text,
        branch: branchCode.optional(),
        department: z.string().max(100).optional(),
        position: z.string().max(100).optional(),
      })
      .parse(req.body);
  await transaction(async (db) => {
    await query(
      "SELECT pg_advisory_xact_lock(hashtext('kun-admin-roles'))",
      [],
      db,
    );
    const before = await one(
      "SELECT u.id,u.name,u.email,u.active,e.branch,coalesce(aa.level,0) AS admin_level FROM users u LEFT JOIN employees e ON e.user_id=u.id LEFT JOIN admin_accounts aa ON aa.user_id=u.id WHERE u.id=$1 FOR UPDATE OF u",
      [id],
      db,
    );
    assert(before);
    assert(
      isRoot(req) || before.admin_level === 0,
      "Admin cấp 2 không được sửa hoặc khóa tài khoản quản trị",
      403,
    );
    if (d.role_ids) await validateAccountRoles(req, d.role_ids, db, id);
    if (id === req.auth.id)
      assert(d.active, "Không được khóa chính tài khoản đang dùng", 400);
    assert(
      before.admin_level !== 1 || d.active,
      "Admin tổng phải luôn hoạt động",
      409,
    );
    await query(
      "UPDATE users SET name=$1,active=$2,session_version=session_version+1 WHERE id=$3",
      [d.name, d.active, id],
      db,
    );
    const employee = await one(
      "UPDATE employees SET name=$1,active=$2,department=coalesce($3,department),position=coalesce($4,position),branch=coalesce($5,branch) WHERE user_id=$6 RETURNING user_id",
      [d.name, d.active, d.department ?? null, d.position ?? null, d.branch ?? null, id],
      db,
    );
    if (!employee && d.branch && before.admin_level === 0)
      await query(
        "INSERT INTO employees(user_id,code,name,active,department,position,branch) VALUES($1::uuid,'NV-'||upper(substr($1::text,1,8)),$2,$3,$4,$5,$6)",
        [id, d.name, d.active, d.department ?? null, d.position ?? null, d.branch],
        db,
      );
    if (d.role_ids) {
      await query(
        "DELETE FROM user_roles WHERE user_id=$1 AND NOT (role_id=ANY($2::uuid[]))",
        [id, d.role_ids],
        db,
      );
      for (const r of d.role_ids)
        await query(
          "INSERT INTO user_roles(user_id,role_id) SELECT $1::uuid,$2::uuid WHERE NOT EXISTS(SELECT 1 FROM user_roles WHERE user_id=$1 AND role_id=$2)",
          [id, r],
          db,
        );
    }
    await audit(db, req, "UPDATE_ACCOUNT", "users", id, before, d);
  });
  res.json({ ok: true });
});
admin.get("/admin/roles", async (_req, res) =>
  res.json({
    roles: await query(
      "SELECT r.*,EXISTS(SELECT 1 FROM admin_accounts aa WHERE aa.level=r.admin_level) AS occupied,coalesce(array_agg(rp.permission) FILTER(WHERE rp.permission IS NOT NULL),'{}') AS permissions FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id GROUP BY r.id ORDER BY r.admin_level DESC,r.name",
    ),
    permissions: await query("SELECT code FROM permissions ORDER BY code"),
    employeePermissions,
  }),
);
admin.post("/admin/roles", rootOnly, async (req, res) => {
  const d = z
    .object({
      name: text,
      scope: z.enum(["ALL", "ASSIGNED"]),
      permissions: z.array(text).min(1),
    })
    .parse(req.body);
  assert(
    !d.permissions.some((p) => managementPermissions.includes(p)),
    "Quyền quản trị được dành riêng cho hai vai trò hệ thống",
    403,
  );
  assert(
    d.scope === "ASSIGNED" && validEmployeePermissions(d.permissions),
    "Vai trò nhân viên chỉ được nhận việc, cập nhật và báo cáo trong phạm vi được giao",
    403,
  );
  const role = await transaction(async (db) => {
    const r = await one(
      "INSERT INTO roles(name,scope) VALUES($1,$2) RETURNING *",
      [d.name, d.scope],
      db,
    );
    for (const p of d.permissions)
      await query("INSERT INTO role_permissions VALUES($1,$2)", [r!.id, p], db);
    await audit(db, req, "CREATE_ROLE", "roles", r!.id, null, d);
    return r;
  });
  res.status(201).json(role);
});
admin.patch("/admin/roles/:id", rootOnly, async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        scope: z.enum(["ALL", "ASSIGNED"]),
        permissions: z.array(text).min(1),
      })
      .parse(req.body);
  assert(
    !d.permissions.some((p) => managementPermissions.includes(p)),
    "Không được cấp quyền quản trị cho vai trò nhân viên",
    403,
  );
  assert(
    d.scope === "ASSIGNED" && validEmployeePermissions(d.permissions),
    "Vai trò nhân viên chỉ được nhận việc, cập nhật và báo cáo trong phạm vi được giao",
    403,
  );
  await transaction(async (db) => {
    const r = await one("SELECT * FROM roles WHERE id=$1 FOR UPDATE", [id], db);
    assert(r);
    assert(r.admin_level === 0, "Vai trò quản trị hệ thống được bảo vệ", 409);
    await query("UPDATE roles SET scope=$1 WHERE id=$2", [d.scope, id], db);
    await query("DELETE FROM role_permissions WHERE role_id=$1", [id], db);
    for (const p of d.permissions)
      await query("INSERT INTO role_permissions VALUES($1,$2)", [id, p], db);
    await audit(db, req, "UPDATE_ROLE", "roles", id, r, d);
  });
  res.json({ ok: true });
});
admin.get("/admin/settings", rootOnly, async (_req, res) =>
  res.json(await query("SELECT * FROM system_settings ORDER BY key")),
);
admin.put("/admin/settings/:key", rootOnly, async (req, res) => {
  const key = z.enum(["finance_policy", "case_prefix"]).parse(req.params.key);
  let value: unknown;
  if (key === "case_prefix")
    value = z
      .string()
      .regex(/^[A-Z0-9]{2,8}$/)
      .parse(req.body.value);
  else
    value = z
      .object({
        confirmed: z.boolean(),
        rounding: z.literal("HALF_UP_VND"),
        recognition: z.literal("MANUAL"),
        commission_trigger: z.literal("COMPLETED_TASK"),
      })
      .parse(req.body.value);
  await transaction(async (db) => {
    const before = await one(
      "SELECT * FROM system_settings WHERE key=$1 FOR UPDATE",
      [key],
      db,
    );
    await query(
      "UPDATE system_settings SET value=$1,updated_by=$2,updated_at=now() WHERE key=$3",
      [JSON.stringify(value), req.auth.id, key],
      db,
    );
    await audit(db, req, "CONFIGURE", "system_settings", key, before, {
      value,
    });
  });
  res.json({ ok: true });
});
const tables = {
  services: "service_catalog",
  caseTypes: "case_types",
  expenseCategories: "expense_categories",
} as const;
admin.post("/admin/catalog/:type", async (req, res) => {
  const type = z
      .enum(["services", "caseTypes", "expenseCategories"])
      .parse(req.params.type),
    d = z
      .object({
        name: text,
        description: z.string().max(1000).default(""),
        default_price: money.default("0"),
      })
      .parse(req.body);
  assert(
    type !== "expenseCategories" || isRoot(req),
    "Danh mục tài chính do Admin tổng quản lý",
    403,
  );
  const row = await transaction(async (db) => {
    const row =
      type === "services"
        ? await one(
            "INSERT INTO service_catalog(name,description,default_price) VALUES($1,$2,$3) RETURNING *",
            [d.name, d.description, d.default_price],
            db,
          )
        : await one(
            `INSERT INTO ${tables[type]}(name) VALUES($1) RETURNING *`,
            [d.name],
            db,
          );
    await audit(db, req, "CREATE_CATALOG", tables[type], row!.id, null, row);
    return row;
  });
  res.status(201).json(row);
});
admin.patch("/admin/catalog/:type/:id", async (req, res) => {
  const type = z
      .enum(["services", "caseTypes", "expenseCategories"])
      .parse(req.params.type),
    id = uuid.parse(req.params.id),
    d = z
      .object({
        name: text,
        active: z.boolean(),
        default_price: money.default("0"),
        description: z.string().max(1000).default(""),
      })
      .parse(req.body);
  assert(
    type !== "expenseCategories" || isRoot(req),
    "Danh mục tài chính do Admin tổng quản lý",
    403,
  );
  await transaction(async (db) => {
    const before = await one(
      `SELECT * FROM ${tables[type]} WHERE id=$1 FOR UPDATE`,
      [id],
      db,
    );
    assert(before);
    if (type === "services")
      await query(
        "UPDATE service_catalog SET name=$1,active=$2,default_price=$3,description=$4 WHERE id=$5",
        [d.name, d.active, d.default_price, d.description, id],
        db,
      );
    else
      await query(
        `UPDATE ${tables[type]} SET name=$1,active=$2 WHERE id=$3`,
        [d.name, d.active, id],
        db,
      );
    await audit(db, req, "UPDATE_CATALOG", tables[type], id, before, d);
  });
  res.json({ ok: true });
});
admin.get("/commission-rules", permit("commissions.read"), async (_req, res) =>
  res.json(
    await query(
      "SELECT r.*,s.name AS service_name FROM commission_rules r LEFT JOIN service_catalog s ON s.id=r.catalog_id ORDER BY r.effective_from DESC",
    ),
  ),
);
admin.post(
  "/commission-rules",
  permit("commissions.write"),
  async (req, res) => {
    const d = z
      .object({
        name: text,
        catalog_id: uuid,
        basis: z.enum(["REVENUE", "GROSS_PROFIT", "FIXED"]),
        rate_bps: z.coerce.number().int().min(0).max(10000).default(0),
        fixed_amount: money.default("0"),
        effective_from: date,
        effective_to: date.nullable().default(null),
        demo: z.boolean().default(true),
      })
      .refine(
        (v) => !v.effective_to || v.effective_to >= v.effective_from,
        "Khoảng hiệu lực không hợp lệ",
      )
      .parse(req.body);
    const row = await transaction(async (db) => {
      const r = await one(
        "INSERT INTO commission_rules(name,catalog_id,basis,rate_bps,fixed_amount,effective_from,effective_to,demo,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",
        [
          d.name,
          d.catalog_id,
          d.basis,
          d.rate_bps,
          d.fixed_amount,
          d.effective_from,
          d.effective_to,
          d.demo,
          req.auth.id,
        ],
        db,
      );
      await audit(
        db,
        req,
        "CREATE_VERSION",
        "commission_rules",
        r!.id,
        null,
        r,
      );
      return r;
    });
    res.status(201).json(row);
  },
);
