import { Router } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile, unlink, readFile } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { query, one, transaction } from "../../infrastructure/database.js";
import {
  assert,
  uuid,
  text,
  date,
  priority,
  status,
  paging,
  AppError,
} from "../../core/http.js";
import {
  permit,
  taskScopeSQL,
  taskAccess,
  attachmentAccess,
  caseAccess,
  has,
} from "../../core/auth.js";
import { audit } from "../../core/audit.js";
import { branchCode } from "../../core/branches.js";
import { env } from "../../config/env.js";
import { createTask } from "./create-task.js";
import { taskProgressSQL } from "./task-progress.js";
import { teamProgress } from "./team-progress.js";
export const operations = Router();
operations.use("/tasks/team-progress", teamProgress);
operations.get("/tasks", permit("tasks.read"), async (req, res) => {
  const p = paging(req),
    f = z
      .object({
        status: status.or(z.enum(["", "DECLINED"])).default(""),
        view: z.enum(["all", "designated"]).default("all"),
        assignee: uuid.or(z.literal("")).default(""),
        case_id: uuid.or(z.literal("")).default(""),
        deadline: z.enum(["", "overdue", "upcoming"]).default(""),
        branch: branchCode.optional(),
      })
      .parse(req.query);
  const params = [
    `%${p.q}%`,
    f.status,
    f.assignee || null,
    f.case_id || null,
    f.deadline,
    req.auth.id,
    f.branch ?? null,
  ];
  const designated = f.view === "designated";
  const activeCases =
    req.auth.adminLevel === 0 ? " AND c.status<>'ARCHIVED'" : "";
  const where = `${taskScopeSQL(req, "t", 6)} AND $6::uuid IS NOT NULL AND ($7::text IS NULL OR c.branch=$7) AND (t.title ILIKE $1 OR c.code ILIKE $1 OR c.payment_code ILIKE $1 OR cu.name ILIKE $1 OR c.company_name ILIKE $1) AND ($2='' OR t.status=$2) AND ($3::uuid IS NULL OR t.assignee_id=$3) AND ($4::uuid IS NULL OR t.case_id=$4) AND ($5='' OR (t.status IN ('WAITING','PROCESSING') AND (($5='overdue' AND t.due_at<CURRENT_DATE) OR ($5='upcoming' AND t.due_at BETWEEN CURRENT_DATE AND CURRENT_DATE+3))))${activeCases}${designated ? " AND t.assignee_id=$6 AND t.status IN ('WAITING','DECLINED') AND c.status IN ('PREPARING','PROCESSING','WAITING')" : ""}`;
  const joins =
    "FROM tasks t JOIN cases c ON c.id=t.case_id LEFT JOIN customers cu ON cu.id=c.customer_id JOIN users u ON u.id=t.assignee_id JOIN case_services cs ON cs.id=t.service_id";
  const order =
    p.sort === "newest"
      ? "t.created_at DESC"
      : p.sort === "name"
        ? "t.title"
        : "t.due_at";
  const rows = await query(
    `SELECT t.*,c.code AS case_code,c.payment_code,cu.name AS customer_name,u.name AS assignee_name,cs.name AS service_name,(SELECT count(*)::int FROM task_reports tr WHERE tr.task_id=t.id) AS report_count,${taskProgressSQL} AS progress ${joins} WHERE ${where} ORDER BY ${designated ? "(t.status='WAITING') DESC," : ""}${order},t.id LIMIT $8 OFFSET $9`,
    [...params, p.limit, p.offset],
  );
  const total = await one(
    `SELECT count(*)::int AS total ${joins} WHERE ${where}`,
    params,
  );
  res.json({ items: rows, total: total!.total, page: p.page, limit: p.limit });
});
operations.post("/tasks", permit("tasks.assign"), async (req, res) => {
  const d = z
    .object({
      case_id: uuid,
      service_id: uuid,
      title: text,
      description: z.string().max(3000).default(""),
      assignee_id: uuid,
      start_at: date,
      due_at: date,
      priority: priority.default("NORMAL"),
    })
    .refine((v) => v.due_at >= v.start_at, "Deadline không hợp lệ")
    .parse(req.body);
  const result = await transaction(async (db) => {
    const c = await caseAccess(req, d.case_id, db, true);
    assert(
      !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(c.status),
      "Hồ sơ đã đóng",
      409,
    );
    assert(
      await one(
        "SELECT id FROM case_services WHERE id=$1 AND case_id=$2",
        [d.service_id, d.case_id],
        db,
      ),
      "Dịch vụ không thuộc hồ sơ",
      400,
    );
    assert(
      await one(
        "SELECT id FROM users WHERE id=$1 AND active",
        [d.assignee_id],
        db,
      ),
      "Nhân viên không hoạt động",
      400,
    );
    if (req.auth.adminLevel === 2)
      assert(
        !(await one(
          "SELECT user_id FROM admin_accounts WHERE user_id=$1",
          [d.assignee_id],
          db,
        )),
        "Vui lòng phân công cho tài khoản nhân viên",
        400,
      );
    return createTask(db, req, d);
  });
  res.status(201).json(result);
});
operations.post(
  "/tasks/:id/decline",
  permit("tasks.update"),
  async (req, res) => {
    assert(
      req.auth.adminLevel === 0,
      "Chỉ nhân viên được chỉ định mới có thể từ chối",
      403,
    );
    const id = uuid.parse(req.params.id);
    const { reason } = z.object({ reason: text }).parse(req.body);
    const result = await transaction(async (db) => {
      const current = await taskAccess(req, id, db);
      const dossier = await caseAccess(req, current.case_id, db, true);
      const task = await one(
        "SELECT * FROM tasks WHERE id=$1 FOR UPDATE",
        [id],
        db,
      );
      assert(
        task && task.assignee_id === req.auth.id,
        "Không có quyền truy cập công việc",
        404,
      );
      assert(
        ["PREPARING", "PROCESSING", "WAITING"].includes(dossier.status),
        "Hồ sơ đã đóng",
        409,
      );
      assert(
        task.status === "WAITING",
        "Chỉ có thể từ chối khi công việc đang chờ tiếp nhận",
        409,
      );
      assert(
        !(await one(
          "SELECT id FROM commission_records WHERE task_id=$1 AND status IN ('PENDING','APPROVED','PAID') LIMIT 1",
          [id],
          db,
        )),
        "Đầu việc đã phát sinh hoa hồng chờ duyệt hoặc đã duyệt",
        409,
      );
      const updated = await one(
        "UPDATE tasks SET status='DECLINED',decline_reason=$1,updated_at=now() WHERE id=$2 RETURNING *",
        [reason, id],
        db,
      );
      await query(
        "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,'WAITING','DECLINED',$2)",
        [id, req.auth.id],
        db,
      );
      await query(
        `INSERT INTO notifications(user_id,title,message,case_id)
       SELECT u.id,'Nhân viên từ chối đầu việc',$1,$2 FROM users u
       WHERE u.active AND (u.id=$3 OR EXISTS (SELECT 1 FROM admin_accounts a WHERE a.level=2 AND a.user_id=u.id))`,
        [
          `${req.auth.name} · ${task.title} · Lý do: ${reason}`,
          task.case_id,
          task.assigned_by,
        ],
        db,
      );
      await audit(db, req, "DECLINE", "tasks", id, task, updated);
      return updated;
    });
    res.json(result);
  },
);
operations.patch("/tasks/:id", permit("tasks.update"), async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        status: status.optional(),
        notes: z.string().max(6000).optional(),
        assignee_id: uuid.optional(),
        due_at: date.optional(),
      })
      .parse(req.body);
  const result = await transaction(async (db) => {
    const first = await taskAccess(req, id, db);
    const parent = await caseAccess(req, first.case_id, db, true);
    const t = await one("SELECT * FROM tasks WHERE id=$1 FOR UPDATE", [id], db);
    assert(t);
    const reassigned =
      d.assignee_id != null &&
      (d.assignee_id !== t.assignee_id || t.status === "DECLINED");
    const coordinator = req.auth.adminLevel === 2;
    if (coordinator)
      assert(
        !d.status || d.status === t.status,
        "Nhân viên tự nhận việc và báo cáo kết quả",
        403,
      );
    if (req.auth.adminLevel === 0) {
      assert(!d.assignee_id && !d.due_at, "Không có quyền giao việc", 403);
      assert(
        t.status === "WAITING" && d.status === "PROCESSING",
        "Nhận việc đang chờ hoặc gửi báo cáo để cập nhật tiến độ",
        409,
      );
    }
    assert(
      t.status !== "DECLINED" || !d.status || reassigned,
      "Hãy giao lại đầu việc đã bị từ chối",
      409,
    );
    const nextStatus =
      reassigned && (coordinator || t.status === "DECLINED")
        ? "WAITING"
        : (d.status ?? t.status);
    const nextNotes = coordinator
      ? reassigned
        ? ""
        : t.notes
      : (d.notes ?? t.notes);
    assert(
      !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(parent.status),
      "Hồ sơ đã đóng; cần mở lại trước khi sửa đầu việc",
      409,
    );
    if ((nextStatus !== t.status && nextStatus !== "COMPLETED") || reassigned)
      assert(
        !(await one(
          "SELECT id FROM commission_records WHERE task_id=$1 AND status IN ('PENDING','APPROVED','PAID') LIMIT 1",
          [id],
          db,
        )),
        "Đầu việc đã phát sinh hoa hồng chờ duyệt hoặc đã duyệt",
        409,
      );
    assert(
      has(req, "tasks.assign") || t.assignee_id === req.auth.id,
      "Chỉ người được giao mới được cập nhật",
      403,
    );
    if (d.assignee_id || d.due_at)
      assert(has(req, "tasks.assign"), "Không có quyền giao việc", 403);
    if (d.assignee_id)
      assert(
        await one(
          "SELECT id FROM users WHERE id=$1 AND active",
          [d.assignee_id],
          db,
        ),
        "Nhân viên không hoạt động",
        400,
      );
    if (d.assignee_id && req.auth.adminLevel === 2)
      assert(
        !(await one(
          "SELECT user_id FROM admin_accounts WHERE user_id=$1",
          [d.assignee_id],
          db,
        )),
        "Vui lòng phân công cho tài khoản nhân viên",
        400,
      );
    assert(!d.due_at || d.due_at >= t.start_at, "Deadline không hợp lệ", 400);
    const row = await one(
      `UPDATE tasks SET status=$1,notes=$2,assignee_id=coalesce($3,assignee_id),due_at=coalesce($4,due_at),
       decline_reason=CASE WHEN $1='DECLINED' THEN decline_reason END,
       assigned_by=CASE WHEN $6 THEN $7::uuid ELSE assigned_by END,updated_at=now() WHERE id=$5 RETURNING *`,
      [
        nextStatus,
        nextNotes,
        d.assignee_id || null,
        d.due_at || null,
        id,
        reassigned,
        req.auth.id,
      ],
      db,
    );
    if (nextStatus !== t.status)
      await query(
        "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,$2,$3,$4)",
        [id, t.status, nextStatus, req.auth.id],
        db,
      );
    if (nextStatus !== t.status)
      await query(
        "INSERT INTO notifications(user_id,title,message,case_id) SELECT owner_id,$1,$2,id FROM cases WHERE id=$3",
        ["Cập nhật đầu việc", `${t.title}: ${nextStatus}`, t.case_id],
        db,
      );
    if (reassigned)
      await query(
        "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,$2,$3,$4)",
        [d.assignee_id, "Đầu việc được giao lại", t.title, t.case_id],
        db,
      );
    await audit(db, req, "UPDATE", "tasks", id, t, row);
    return row;
  });
  res.json(result);
});
operations.get("/tasks/:id/history", permit("tasks.read"), async (req, res) => {
  const id = uuid.parse(req.params.id);
  await taskAccess(req, id);
  res.json(
    await query(
      "SELECT h.*,u.name AS actor_name FROM task_status_history h LEFT JOIN users u ON u.id=h.actor_id WHERE task_id=$1 ORDER BY created_at DESC",
      [id],
    ),
  );
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 },
});
function sniff(buffer: Buffer) {
  if (buffer.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "image/png";
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255)
    return "image/jpeg";
  return null;
}
operations.post(
  "/files",
  permit("files.write"),
  upload.single("file"),
  async (req, res) => {
    const d = z
      .object({
        case_id: uuid,
        service_id: uuid.optional(),
        task_id: uuid.optional(),
        document_key: uuid.optional(),
        category: z.string().trim().min(1).max(100).default("Khác"),
      })
      .parse(req.body);
    assert(req.file, "Chưa chọn tệp", 400);
    const mime = sniff(req.file.buffer);
    assert(
      mime && mime === req.file.mimetype,
      "Chỉ chấp nhận PDF, PNG, JPEG đúng định dạng",
      400,
    );
    await caseAccess(req, d.case_id);
    const dir = path.resolve(env.STORAGE_PATH, "documents");
    await mkdir(dir, { recursive: true });
    const key = randomUUID(),
      keyPath = path.join(dir, key);
    await writeFile(keyPath, req.file.buffer, { mode: 0o600 });
    try {
      const row = await transaction(async (db) => {
        const dossier = await caseAccess(req, d.case_id, db, true);
        if (req.auth.scope === "ASSIGNED") {
          if (d.task_id) {
            const task = await taskAccess(req, d.task_id, db);
            assert(
              task.case_id === d.case_id &&
                (!d.service_id || d.service_id === task.service_id),
              "Công việc không thuộc hồ sơ/dịch vụ",
              400,
            );
            d.service_id = task.service_id;
          } else {
            assert(
              has(req, "cases.intake") &&
                dossier.created_by === req.auth.id &&
                !d.service_id &&
                !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(
                  dossier.status,
                ),
              "Hãy liên kết tài liệu với đầu việc hoặc tải vào hồ sơ đang mở do bạn tạo",
              400,
            );
          }
        }
        if (d.service_id)
          assert(
            await one(
              "SELECT id FROM case_services WHERE id=$1 AND case_id=$2",
              [d.service_id, d.case_id],
              db,
            ),
            "Dịch vụ không thuộc hồ sơ",
            400,
          );
        if (d.task_id)
          assert(
            await one(
              "SELECT id FROM tasks WHERE id=$1 AND case_id=$2 AND ($3::uuid IS NULL OR service_id=$3)",
              [d.task_id, d.case_id, d.service_id || null],
              db,
            ),
            "Đầu việc không thuộc hồ sơ/dịch vụ",
            400,
          );
        let version = 1;
        const documentKey = d.document_key || randomUUID();
        if (d.document_key) {
          const previous = await one(
            "SELECT * FROM attachments WHERE document_key=$1 ORDER BY version DESC LIMIT 1",
            [d.document_key],
            db,
          );
          assert(
            previous && previous.case_id === d.case_id,
            "Tài liệu gốc không hợp lệ",
            400,
          );
          await attachmentAccess(req, previous, db);
          if (req.auth.scope === "ASSIGNED")
            assert(
              d.task_id
                ? previous.task_id === d.task_id
                : !previous.task_id &&
                    !previous.service_id &&
                    previous.uploaded_by === req.auth.id,
              "Bạn không có quyền bổ sung phiên bản tài liệu này",
              403,
            );
          version = previous.version + 1;
        }
        const row = await one(
          "INSERT INTO attachments(case_id,customer_id,service_id,task_id,document_key,version,name,category,mime,size,storage_key,uploaded_by) SELECT $1,customer_id,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 FROM cases WHERE id=$1 RETURNING id,name,version,category,status,size,created_at",
          [
            d.case_id,
            d.service_id || null,
            d.task_id || null,
            documentKey,
            version,
            path
              .basename(req.file!.originalname)
              .replace(/[\r\n]/g, "")
              .slice(0, 200),
            d.category,
            mime,
            req.file!.size,
            key,
            req.auth.id,
          ],
          db,
        );
        await audit(db, req, "UPLOAD", "attachments", row!.id, null, {
          ...row,
          case_id: d.case_id,
        });
        return row;
      });
      res.status(201).json(row);
    } catch (e) {
      await unlink(keyPath);
      throw e;
    }
  },
);
operations.get(
  "/files/:id/download",
  permit("files.read"),
  async (req, res) => {
    const row = await one("SELECT * FROM attachments WHERE id=$1", [
      uuid.parse(req.params.id),
    ]);
    assert(row);
    await attachmentAccess(req, row);
    assert(/^[a-f0-9-]{36}$/.test(row.storage_key), "Tệp không hợp lệ", 400);
    await audit(
      (await import("../../infrastructure/database.js")).pool,
      req,
      "DOWNLOAD",
      "attachments",
      row.id,
      null,
      { name: row.name },
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", row.mime);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`,
    );
    res.send(
      await readFile(
        path.resolve(env.STORAGE_PATH, "documents", row.storage_key),
      ),
    );
  },
);
operations.patch("/files/:id", permit("files.write"), async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        status: z.enum(["MISSING", "RECEIVED", "REVIEW", "VALID", "INVALID"]),
      })
      .parse(req.body);
  await transaction(async (db) => {
    const row = await one(
      "SELECT * FROM attachments WHERE id=$1 FOR UPDATE",
      [id],
      db,
    );
    assert(row);
    await attachmentAccess(req, row, db);
    if (req.auth.scope === "ASSIGNED")
      assert(
        row.uploaded_by === req.auth.id && row.task_id,
        "Chỉ được cập nhật tài liệu kết quả do mình tải lên",
        403,
      );
    await query(
      "UPDATE attachments SET status=$1 WHERE id=$2",
      [d.status, id],
      db,
    );
    await audit(
      db,
      req,
      "STATUS",
      "attachments",
      id,
      { status: row.status },
      d,
    );
  });
  res.json({ ok: true });
});
operations.get("/notifications", async (req, res) =>
  res.json(
    await query(
      `SELECT n.*,issue.status AS task_issue_status FROM notifications n
       LEFT JOIN task_issues issue ON issue.id=n.task_issue_id
       WHERE n.user_id=$1 AND (n.task_issue_id IS NULL OR EXISTS (
         SELECT 1 FROM case_submission_results submission WHERE submission.issue_id=n.task_issue_id
       )) ORDER BY n.created_at DESC LIMIT 100`,
      [req.auth.id],
    ),
  ),
);
operations.post("/notifications/:id/read", async (req, res) => {
  await query(
    "UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2",
    [uuid.parse(req.params.id), req.auth.id],
  );
  res.json({ ok: true });
});
operations.get("/employees", permit("employees.read"), async (req, res) => {
  const p = paging(req);
  res.json({
    items: await query(
      "SELECT e.*,u.email,u.active AS account_active,(SELECT count(*)::int FROM tasks t WHERE t.assignee_id=e.user_id AND t.status IN ('WAITING','PROCESSING')) AS active_tasks FROM employees e LEFT JOIN users u ON u.id=e.user_id WHERE e.name ILIKE $1 OR e.code ILIKE $1 ORDER BY e.name LIMIT $2 OFFSET $3",
      [`%${p.q}%`, p.limit, p.offset],
    ),
    total: (await one(
      "SELECT count(*)::int AS total FROM employees WHERE name ILIKE $1 OR code ILIKE $1",
      [`%${p.q}%`],
    ))!.total,
  });
});
operations.use((_req, _res, next) => next());
export { AppError };
