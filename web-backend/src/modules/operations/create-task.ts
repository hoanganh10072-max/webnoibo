import type { Request } from "express";
import { one, query, type DB } from "../../infrastructure/database.js";
import { audit } from "../../core/audit.js";
import type { Priority } from "../../core/http.js";

type TaskAssignment = {
  case_id: string;
  service_id: string;
  title: string;
  description: string;
  assignee_id: string;
  start_at: string;
  due_at: string;
  priority: Priority;
};

// The caller validates the case, service and assignee within the same transaction.
export async function createTask(
  db: DB,
  req: Request,
  assignment: TaskAssignment,
  initialStatus: "WAITING" | "PROCESSING" = "WAITING",
) {
  const task = (await one(
    `INSERT INTO tasks(case_id,service_id,title,description,assignee_id,assigned_by,start_at,due_at,priority,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [
      assignment.case_id,
      assignment.service_id,
      assignment.title,
      assignment.description,
      assignment.assignee_id,
      req.auth.id,
      assignment.start_at,
      assignment.due_at,
      assignment.priority,
      initialStatus,
    ],
    db,
  ))!;
  await query(
    "INSERT INTO task_status_history(task_id,new_status,actor_id) VALUES($1,$2,$3)",
    [task.id, initialStatus, req.auth.id],
    db,
  );
  if (initialStatus === "WAITING")
    await query(
      "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,$2,$3,$4)",
      [
        assignment.assignee_id,
        "Bạn có đầu việc mới",
        assignment.title,
        assignment.case_id,
      ],
      db,
    );
  await audit(db, req, "CREATE", "tasks", task.id, null, task);
  return task;
}
