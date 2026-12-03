INSERT INTO permissions(code) VALUES('tasks.report'),('task_reports.read');
INSERT INTO role_permissions(role_id,permission) SELECT id,p.code FROM roles CROSS JOIN permissions p WHERE admin_level=1 AND p.code IN ('tasks.report','task_reports.read');
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE admin_level=2);
INSERT INTO role_permissions(role_id,permission) SELECT r.id,p.code FROM roles r CROSS JOIN permissions p WHERE r.admin_level=2 AND p.code IN ('customers.read','customers.write','cases.read','cases.write','tasks.read','tasks.assign','tasks.update','task_reports.read','files.read','files.write','employees.read','admin.manage');
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE admin_level=0);
UPDATE roles SET scope='ASSIGNED' WHERE admin_level=0;
INSERT INTO role_permissions(role_id,permission) SELECT r.id,p.code FROM roles r CROSS JOIN permissions p WHERE r.admin_level=0 AND p.code IN ('cases.read','tasks.read','tasks.update','tasks.report','task_reports.read','files.read','files.write');

CREATE TABLE task_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  author_id uuid NOT NULL REFERENCES users(id),
  progress smallint NOT NULL CHECK(progress BETWEEN 0 AND 100),
  status text NOT NULL CHECK(status IN ('PROCESSING','COMPLETED')),
  content text NOT NULL CHECK(length(trim(content))>0),
  blockers text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_reports_task_date ON task_reports(task_id,created_at DESC);
CREATE TABLE task_report_files (
  report_id uuid NOT NULL REFERENCES task_reports(id),
  attachment_id uuid NOT NULL REFERENCES attachments(id),
  PRIMARY KEY(report_id,attachment_id)
);
CREATE TRIGGER immutable_task_reports BEFORE UPDATE OR DELETE ON task_reports FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
CREATE TRIGGER immutable_task_report_files BEFORE UPDATE OR DELETE ON task_report_files FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
UPDATE users SET session_version=session_version+1;
INSERT INTO audit_logs(action,entity,entity_id,after_data) VALUES ('WORKFLOW_PERMISSION_MIGRATION','system','workflow','{"root":"supervision","secondary":"intake_and_assignment","employees":"assigned_tasks_and_reports"}');
