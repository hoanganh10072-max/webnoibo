import { Router, type Request } from "express";
import { z } from "zod";
import {
  query,
  one,
  transaction,
  type DB,
} from "../../infrastructure/database.js";
import {
  permit,
  taskAccess,
  taskScopeSQL,
  caseAccess,
  attachmentAccess,
} from "../../core/auth.js";
import { uuid, assert, paging } from "../../core/http.js";
import { audit } from "../../core/audit.js";
export const taskReports = Router();
taskReports.get(
  "/task-reports",
  permit("task_reports.read"),
  async (req, res) => {
    const p = paging(req),
      f = z
        .object({
          task_id: uuid.or(z.literal("")).default(""),
          assignee: uuid.or(z.literal("")).default(""),
        })
        .parse(req.query);
    if (f.task_id) await taskAccess(req, f.task_id);
    const values = [
      `%${p.q}%`,
      req.auth.id,
      f.task_id || null,
      f.assignee || null,
    ];
    const joins =
      "FROM task_reports tr JOIN tasks t ON t.id=tr.task_id JOIN cases c ON c.id=t.case_id JOIN users u ON u.id=tr.author_id JOIN users assignee ON assignee.id=t.assignee_id JOIN case_services cs ON cs.id=t.service_id";
    const authors = req.auth.scope === "ASSIGNED" ? "tr.author_id=$2" : "TRUE";
    const where = `${taskScopeSQL(req, "t", 2)} AND ${authors} AND $2::uuid IS NOT NULL AND ($3::uuid IS NULL OR t.id=$3) AND ($4::uuid IS NULL OR t.assignee_id=$4) AND (t.title ILIKE $1 OR c.code ILIKE $1 OR tr.content ILIKE $1 OR u.name ILIKE $1)`;
    const items = await query(
      `SELECT tr.*,t.title AS task_title,tr.status AS task_status,t.assignee_id,assignee.name AS assignee_name,c.id AS case_id,c.code AS case_code,cs.name AS service_name,u.name AS author_name,coalesce((SELECT json_agg(json_build_object('id',a.id,'name',a.name)) FROM task_report_files rf JOIN attachments a ON a.id=rf.attachment_id WHERE rf.report_id=tr.id),'[]') AS attachments ${joins} WHERE ${where} ORDER BY tr.created_at DESC,tr.id DESC LIMIT $5 OFFSET $6`,
      [...values, p.limit, p.offset],
    );
    const total = await one(
      `SELECT count(*)::int AS total ${joins} WHERE ${where}`,
      values,
    );
    res.json({ items, total: total!.total, page: p.page, limit: p.limit });
  },
);
taskReports.post(
  "/tasks/:id/reports",
  permit("tasks.report"),
  async (req, res) => {
    const id = uuid.parse(req.params.id),
      d = z
        .object({
          progress: z.coerce.number().int().min(0).max(100),
          content: z.string().trim().min(1).max(6000),
          blockers: z.string().trim().max(3000).default(""),
          status: z.enum(["PROCESSING", "COMPLETED"]),
          attachment_ids: z.array(uuid).max(20).default([]),
        })
        .refine(
          (v) => v.status !== "COMPLETED" || v.progress === 100,
          "Báo cáo hoàn thành phải đạt 100%",
        )
        .parse(req.body);
    const report = await transaction(async (db) => {
      const first = await taskAccess(req, id, db);
      const parent = await caseAccess(req, first.case_id, db, true);
      const t = await one(
        "SELECT * FROM tasks WHERE id=$1 FOR UPDATE",
        [id],
        db,
      );
      assert(t);
      assert(
        t.assignee_id === req.auth.id,
        "Chỉ nhân viên được giao mới được gửi báo cáo công việc",
        403,
      );
      assert(
        t.status === "PROCESSING" || t.status === "COMPLETED",
        "Vui lòng nhận việc trước khi gửi báo cáo",
        409,
      );
      assert(
        !["COMPLETED", "CANCELLED", "ARCHIVED"].includes(parent.status),
        "Hồ sơ đã đóng",
        409,
      );
      if (d.status !== t.status && d.status !== "COMPLETED")
        assert(
          !(await one(
            "SELECT id FROM commission_records WHERE task_id=$1 AND status IN ('PENDING','APPROVED','PAID')",
            [id],
            db,
          )),
          "Công việc đã phát sinh hoa hồng được khóa trạng thái",
          409,
        );
      const attachments = [...new Set(d.attachment_ids)];
      for (const attachmentId of attachments) {
        const a = await one(
          "SELECT * FROM attachments WHERE id=$1",
          [attachmentId],
          db,
        );
        assert(
          a && a.task_id === id && a.case_id === t.case_id,
          "Tệp đính kèm phải thuộc công việc báo cáo",
          400,
        );
        await attachmentAccess(req, a, db);
      }
      return recordTaskReport(db, req, t, d, attachments);
    });
    res.status(201).json(report);
  },
);

export async function recordTaskReport(
  db: DB,
  req: Request,
  t: {
    id: string;
    case_id: string;
    status: string;
    title: string;
    assigned_by: string | null;
  },
  d: {
    progress: number;
    content: string;
    blockers: string;
    status: "PROCESSING" | "COMPLETED";
  },
  attachments: string[] = [],
) {
  const id = t.id;
  const row = await one(
    "INSERT INTO task_reports(task_id,author_id,progress,content,blockers,status) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
    [id, req.auth.id, d.progress, d.content, d.blockers, d.status],
    db,
  );
  for (const attachmentId of attachments)
    await query(
      "INSERT INTO task_report_files(report_id,attachment_id) VALUES($1,$2)",
      [row!.id, attachmentId],
      db,
    );
  await query(
    "UPDATE tasks SET status=$1,notes=$2,updated_at=now() WHERE id=$3",
    [d.status, d.content, id],
    db,
  );
  if (t.status !== d.status)
    await query(
      "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,$2,$3,$4)",
      [id, t.status, d.status, req.auth.id],
      db,
    );
  await query(
    "INSERT INTO notifications(user_id,title,message,case_id,dedupe_key) SELECT DISTINCT u.id,'Báo cáo công việc mới',$1::text,$2::uuid,'task-report:'||$3::text||':'||u.id::text FROM users u WHERE u.active AND (u.id IN (SELECT user_id FROM admin_accounts) OR u.id=$4::uuid) AND u.id<>$5::uuid ON CONFLICT(dedupe_key) DO NOTHING",
    [
      `${t.title} • ${d.progress}%`,
      t.case_id,
      row!.id,
      t.assigned_by,
      req.auth.id,
    ],
    db,
  );
  await audit(db, req, "SUBMIT_TASK_REPORT", "task_reports", row!.id, null, {
    ...row,
    attachment_ids: attachments,
    status: d.status,
  });
  return row;
}
