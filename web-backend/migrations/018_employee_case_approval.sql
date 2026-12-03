ALTER TABLE cases ADD COLUMN awaiting_approval boolean NOT NULL DEFAULT false;

UPDATE cases c SET awaiting_approval=true
WHERE c.status IN ('PREPARING','PROCESSING','WAITING')
  AND c.created_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM admin_accounts a WHERE a.user_id=c.created_by)
  AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.case_id=c.id);
