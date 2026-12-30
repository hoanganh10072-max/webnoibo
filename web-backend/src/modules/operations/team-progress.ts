import { Router } from "express";
import { z } from "zod";
import { permit } from "../../core/auth.js";
import { branchCode } from "../../core/branches.js";
import { assert, date, paging, uuid } from "../../core/http.js";
import { assignableEmployeeSQL } from "../../core/workflow-permissions.js";
import { one } from "../../infrastructure/database.js";
import { taskProgressSQL } from "./task-progress.js";

export const teamProgress = Router();
teamProgress.use(
  permit("tasks.read"),
  permit("employees.read"),
  (req, _res, next) => {
    assert(
      req.auth.scope === "ALL",
      "Không có quyền xem tiến độ của nhân viên",
      403,
    );
    next();
  },
);

const activity = `WITH report_day AS (
  SELECT coalesce($1::date,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS day
), events AS (
  SELECT h.actor_id,h.task_id,h.new_status,max(h.created_at) AS occurred_at
  FROM task_status_history h JOIN tasks recorded ON recorded.id=h.task_id
  JOIN cases dossier ON dossier.id=recorded.case_id CROSS JOIN report_day
  WHERE h.created_at >= (report_day.day::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    AND h.created_at < ((report_day.day+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    AND ($2::uuid IS NULL OR h.actor_id=$2)
    AND ($3::text IS NULL OR dossier.branch=$3)
    AND (h.new_status='COMPLETED' OR (
      h.new_status='PROCESSING' AND (h.old_status='WAITING' OR h.old_status IS NULL)
    ))
  GROUP BY h.actor_id,h.task_id,h.new_status
), received AS (
  SELECT e.actor_id,t.case_id,t.status,e.occurred_at,
    CASE WHEN t.assignee_id=e.actor_id THEN ${taskProgressSQL} END AS progress
  FROM events e JOIN tasks t ON t.id=e.task_id WHERE e.new_status='PROCESSING'
)`;

teamProgress.get("/", async (req, res) => {
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const summary = await one(
    `${activity}, accepted AS (
       SELECT actor_id,count(DISTINCT case_id)::int AS accepted_cases,
         count(progress)::int AS accepted_tasks,
         count(progress) FILTER(WHERE status='COMPLETED')::int AS done_accepted_tasks,
         round(avg(progress))::int AS accepted_progress
       FROM received GROUP BY actor_id
     ), completed AS (
       SELECT actor_id,count(*)::int AS completed_today
       FROM events WHERE new_status='COMPLETED' GROUP BY actor_id
     ), unfinished AS (
       SELECT t.assignee_id,count(*)::int AS unfinished_tasks
       FROM tasks t JOIN cases dossier ON dossier.id=t.case_id
       WHERE t.assignee_id IS NOT NULL AND t.status IN ('WAITING','PROCESSING')
         AND dossier.status IN ('PREPARING','PROCESSING','WAITING')
         AND ($3::text IS NULL OR dossier.branch=$3)
       GROUP BY t.assignee_id
     )
     SELECT day::text AS today, coalesce((
       SELECT jsonb_agg(employee ORDER BY employee.name,employee.id) FROM (
         SELECT u.id,u.name,coalesce(a.accepted_cases,0) AS accepted_cases,
           coalesce(a.accepted_tasks,0) AS accepted_tasks,
           coalesce(a.done_accepted_tasks,0) AS done_accepted_tasks,a.accepted_progress,
           coalesce(c.completed_today,0) AS completed_today,
           coalesce(p.unfinished_tasks,0) AS unfinished_tasks
         FROM users u LEFT JOIN accepted a ON a.actor_id=u.id LEFT JOIN completed c ON c.actor_id=u.id
         LEFT JOIN unfinished p ON p.assignee_id=u.id
         WHERE ${assignableEmployeeSQL}
       ) AS employee
     ), '[]'::jsonb) AS employees FROM report_day`,
    [null, null, branch],
  );
  res.json(summary);
});

teamProgress.get("/:employeeId/cases", async (req, res) => {
  const employeeId = uuid.parse(req.params.employeeId);
  const requestedDay = z.object({ day: date.optional() }).parse(req.query).day;
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const { page, limit, offset } = paging(req);
  assert(
    await one(
      `SELECT u.id FROM users u WHERE u.id=$1 AND ${assignableEmployeeSQL}`,
      [employeeId],
    ),
    "Không tìm thấy nhân viên",
  );

  const dossiers = await one(
    `${activity}, progress_by_case AS (
       SELECT case_id,max(occurred_at) AS accepted_at,
         count(progress)::int AS accepted_tasks,
         count(progress) FILTER(WHERE status='COMPLETED')::int AS done_accepted_tasks,
         count(*) FILTER(WHERE progress IS NULL)::int AS transferred_tasks,
         round(avg(progress))::int AS accepted_progress
       FROM received GROUP BY case_id
     ), page_items AS (
       SELECT c.id,c.code,c.company_name,cu.name AS customer_name,ct.name AS type_name,
         p.accepted_at,p.accepted_tasks,p.done_accepted_tasks,p.transferred_tasks,p.accepted_progress
       FROM progress_by_case p JOIN cases c ON c.id=p.case_id
       LEFT JOIN customers cu ON cu.id=c.customer_id
       LEFT JOIN case_types ct ON ct.id=c.type_id
       ORDER BY p.accepted_at DESC,c.id LIMIT $4 OFFSET $5
     )
     SELECT day::text AS day,(SELECT count(*)::int FROM progress_by_case) AS total,
       coalesce((SELECT jsonb_agg(item ORDER BY item.accepted_at DESC,item.id) FROM page_items item), '[]'::jsonb) AS items
     FROM report_day`,
    [requestedDay ?? null, employeeId, branch, limit, offset],
  );
  res.json({ ...dossiers, page, limit });
});
