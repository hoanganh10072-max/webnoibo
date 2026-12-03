-- Publish saved work on open dossiers, preserving any work already on the dossier.
WITH planned AS (
  SELECT c.id AS case_id, sc.id AS catalog_id, sc.name, sc.default_price, c.due_at,
         u.id AS assignee_id
  FROM cases c
  CROSS JOIN LATERAL jsonb_to_recordset(c.pending_assignments)
    AS plan(catalog_id uuid, assignee_id uuid)
  JOIN service_catalog sc ON sc.id = plan.catalog_id
  LEFT JOIN users u ON u.id = plan.assignee_id AND u.active
    AND NOT EXISTS (SELECT 1 FROM admin_accounts aa WHERE aa.user_id = u.id)
    AND EXISTS (
      SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
      WHERE ur.user_id = u.id AND rp.permission = 'tasks.update'
    )
  WHERE c.awaiting_approval AND c.status IN ('PREPARING', 'PROCESSING', 'WAITING')
    AND NOT EXISTS (
      SELECT 1 FROM case_services s WHERE s.case_id = c.id AND s.catalog_id = sc.id
    )
), added_services AS (
  INSERT INTO case_services(
    case_id, catalog_id, name, price, status, due_at, owner_id, self_assignable
  )
  SELECT case_id, catalog_id, name, default_price, 'WAITING', due_at,
         assignee_id, assignee_id IS NULL
  FROM planned
  RETURNING id, case_id, name, due_at, owner_id
), added_tasks AS (
  INSERT INTO tasks(
    case_id, service_id, title, description, assignee_id, assigned_by,
    start_at, due_at, priority, status
  )
  SELECT c.id, s.id, s.name, '', s.owner_id, c.created_by,
         c.received_at, s.due_at, c.priority, 'WAITING'
  FROM added_services s JOIN cases c ON c.id = s.case_id
  WHERE s.owner_id IS NOT NULL
  RETURNING id, case_id, title, assignee_id, assigned_by
), recorded_history AS (
  INSERT INTO task_status_history(task_id, new_status, actor_id)
  SELECT id, 'WAITING', assigned_by FROM added_tasks
)
INSERT INTO notifications(user_id, title, message, case_id)
SELECT assignee_id, 'Bạn có đầu việc mới', title, case_id FROM added_tasks;

UPDATE cases
SET awaiting_approval = false, pending_assignments = '[]'::jsonb, updated_at = now()
WHERE awaiting_approval AND status IN ('PREPARING', 'PROCESSING', 'WAITING');

UPDATE notifications
SET title = CASE WHEN title = 'Hồ sơ chờ bàn giao' THEN 'Hồ sơ mới' ELSE title END,
    message = regexp_replace(message, ' · Chưa bàn giao$', '')
WHERE title IN ('Hồ sơ chờ bàn giao', 'Nhân viên đã tải hồ sơ')
  AND message LIKE '% · Chưa bàn giao';
