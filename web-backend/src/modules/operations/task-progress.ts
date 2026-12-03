export const taskProgressSQL = `CASE
  WHEN t.status='COMPLETED' THEN 100
  WHEN t.status IN ('WAITING','DECLINED') THEN 0
  ELSE coalesce((SELECT tr.progress::int FROM task_reports tr
    WHERE tr.task_id=t.id AND tr.created_at >= coalesce((
      SELECT max(h.created_at) FROM task_status_history h
      WHERE h.task_id=t.id AND h.new_status='WAITING'
    ), '-infinity'::timestamptz)
    ORDER BY tr.created_at DESC,tr.id DESC LIMIT 1),0)
END`;
