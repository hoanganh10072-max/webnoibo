import type { Request } from "express";
import { z } from "zod";
import { audit } from "../../core/audit.js";
import { assert, uuid, type Priority } from "../../core/http.js";
import { assignableEmployeeSQL } from "../../core/workflow-permissions.js";
import { one, query, type DB } from "../../infrastructure/database.js";
import { createTask } from "../operations/create-task.js";

export const serviceChanges = z
  .array(
    z.object({
      service_id: uuid,
      task_id: uuid.nullable(),
      previous_assignee_id: uuid.nullable(),
      assignee_id: uuid.nullable(),
      remove: z.boolean().default(false),
    }),
  )
  .max(50)
  .refine(
    (changes) =>
      new Set(changes.map((change) => change.service_id)).size ===
      changes.length,
    "Mỗi dịch vụ chỉ được sửa một lần",
  );

type IntakeService = {
  id: string;
  catalog_id: string;
  name: string;
  due_at: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  task_id: string | null;
  task_status: string | null;
  editable: boolean;
  releasable: boolean;
  removable: boolean;
};

export function intakeServiceRows(db: DB, caseId: string) {
  return query<IntakeService>(
    `SELECT s.id,s.catalog_id,s.name,s.due_at,t.id AS task_id,t.status AS task_status,
            coalesce(t.assignee_id,s.owner_id) AS assignee_id,
            coalesce(work.names,owner.name) AS assignee_name,
            (s.status<>'COMPLETED' AND work.total<=1 AND NOT history.locked_commission AND (
              (t.id IS NULL AND s.status='WAITING')
              OR t.status='PROCESSING'
              OR (t.status IN ('WAITING','DECLINED') AND NOT history.has_work)
            )) AS editable,
            (s.status='WAITING' AND (t.id IS NULL OR (
              t.status='WAITING' AND NOT history.has_work
              AND NOT EXISTS (SELECT 1 FROM task_status_history h WHERE h.task_id=t.id
                              AND (h.old_status IS NOT NULL OR h.new_status<>'WAITING'))
            ))) AS releasable,
            NOT (
              EXISTS (SELECT 1 FROM attachments a WHERE a.service_id=s.id)
              OR EXISTS (SELECT 1 FROM payment_allocations a WHERE a.service_id=s.id)
              OR EXISTS (SELECT 1 FROM refund_allocations a WHERE a.service_id=s.id)
              OR EXISTS (SELECT 1 FROM revenue_entries r WHERE r.service_id=s.id)
              OR EXISTS (SELECT 1 FROM expenses e WHERE e.service_id=s.id)
            ) AS removable
     FROM case_services s
     LEFT JOIN users owner ON owner.id=s.owner_id
     CROSS JOIN LATERAL (
       SELECT count(*)::int AS total,(array_agg(t.id ORDER BY t.id))[1] AS task_id,
              string_agg(DISTINCT worker.name, ', ' ORDER BY worker.name) AS names
       FROM tasks t JOIN users worker ON worker.id=t.assignee_id WHERE t.service_id=s.id
     ) work
     LEFT JOIN tasks t ON work.total=1 AND work.task_id=t.id
     CROSS JOIN LATERAL (
       SELECT (EXISTS (SELECT 1 FROM task_reports r WHERE r.task_id=t.id)
            OR EXISTS (SELECT 1 FROM task_issues i WHERE i.task_id=t.id)
            OR EXISTS (SELECT 1 FROM attachments a WHERE a.task_id=t.id)
            OR EXISTS (SELECT 1 FROM commission_records cr WHERE cr.task_id=t.id)) AS has_work,
            EXISTS (SELECT 1 FROM commission_records cr WHERE cr.task_id=t.id
                    AND cr.status IN ('PENDING','APPROVED','PAID')) AS locked_commission
     ) history
     WHERE s.case_id=$1 ORDER BY s.created_at,s.id`,
    [caseId],
    db,
  );
}

// Callers hold the dossier lock used by assignment, claim and reporting.
export async function editIntakeServices(
  db: DB,
  req: Request,
  dossier: {
    id: string;
    received_at: string;
    due_at: string;
    priority: Priority;
  },
  changes: z.output<typeof serviceChanges>,
) {
  const services = new Map(
    (await intakeServiceRows(db, dossier.id)).map((service) => [
      service.id,
      service,
    ]),
  );
  const assigneeIds = [
    ...new Set(changes.flatMap((change) => change.assignee_id ?? [])),
  ];
  if (assigneeIds.length) {
    const eligible = await query(
      `SELECT u.id FROM users u WHERE u.id=ANY($1::uuid[]) AND ${assignableEmployeeSQL}
       ORDER BY u.id FOR SHARE`,
      [assigneeIds],
      db,
    );
    assert(
      eligible.length === assigneeIds.length,
      "Nhân viên được chọn không thể nhận việc",
      400,
    );
  }
  for (const change of changes) {
    const service = services.get(change.service_id);
    assert(
      service?.editable &&
        service.task_id === change.task_id &&
        service.assignee_id === change.previous_assignee_id,
      "Đầu việc đã thay đổi hoặc không thể đổi người phụ trách. Hãy mở lại biểu mẫu.",
      409,
    );
    if (change.remove || !change.assignee_id) {
      assert(service.releasable, "Đầu việc đã có lịch sử xử lý", 409);
      if (change.remove)
        assert(
          service.removable && !change.assignee_id,
          "Dịch vụ đã phát sinh dữ liệu",
          409,
        );
      if (service.task_id) {
        const before = await one(
          "SELECT * FROM tasks WHERE id=$1",
          [service.task_id],
          db,
        );
        await query(
          "DELETE FROM task_status_history WHERE task_id=$1",
          [service.task_id],
          db,
        );
        await query("DELETE FROM tasks WHERE id=$1", [service.task_id], db);
        await audit(
          db,
          req,
          "UNASSIGN",
          "tasks",
          service.task_id,
          before,
          null,
        );
      }
    }
    if (change.remove) {
      const [deleted] = await query(
        "DELETE FROM case_services WHERE id=$1 RETURNING *",
        [service.id],
        db,
      );
      await audit(
        db,
        req,
        "REMOVE_SERVICE",
        "cases",
        dossier.id,
        deleted,
        null,
      );
      continue;
    }

    const inProgress = service.task_status === "PROCESSING";
    const startAt = dossier.received_at;
    const dueAt =
      service.due_at && service.due_at >= startAt
        ? service.due_at
        : dossier.due_at;
    const updated = await one(
      "UPDATE case_services SET owner_id=$1,self_assignable=$1::uuid IS NULL,due_at=$2 WHERE id=$3 RETURNING *",
      [change.assignee_id, inProgress ? service.due_at : dueAt, service.id],
      db,
    );
    await audit(
      db,
      req,
      "ASSIGN",
      "case_services",
      service.id,
      service,
      updated,
    );
    if (!change.assignee_id) continue;
    if (!service.task_id) {
      await createTask(db, req, {
        case_id: dossier.id,
        service_id: service.id,
        title: service.name,
        description: "",
        assignee_id: change.assignee_id,
        start_at: startAt,
        due_at: dueAt,
        priority: dossier.priority,
      });
      continue;
    }
    const before = await one(
      "SELECT * FROM tasks WHERE id=$1",
      [service.task_id],
      db,
    );
    const nextStatus = inProgress ? "PROCESSING" : "WAITING";
    const task = await one(
      `UPDATE tasks SET assignee_id=$1,assigned_by=$2,status=$3,decline_reason=NULL,
         start_at=CASE WHEN $3='PROCESSING' THEN start_at ELSE $4 END,
         due_at=CASE WHEN $3='PROCESSING' THEN due_at ELSE $5 END,
         updated_at=now() WHERE id=$6 RETURNING *`,
      [
        change.assignee_id,
        req.auth.id,
        nextStatus,
        startAt,
        dueAt,
        service.task_id,
      ],
      db,
    );
    if (service.task_status !== nextStatus)
      await query(
        "INSERT INTO task_status_history(task_id,old_status,new_status,actor_id) VALUES($1,$2,$3,$4)",
        [service.task_id, service.task_status, nextStatus, req.auth.id],
        db,
      );
    await query(
      "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,'Đầu việc được giao lại',$2,$3)",
      [change.assignee_id, service.name, dossier.id],
      db,
    );
    await audit(db, req, "UPDATE", "tasks", service.task_id, before, task);
  }
}
