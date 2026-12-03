INSERT INTO permissions(code) VALUES ('cases.intake');

INSERT INTO role_permissions(role_id, permission)
SELECT id, 'cases.intake' FROM roles WHERE admin_level=0;

CREATE INDEX cases_created_by_intake ON cases(created_by, created_at DESC);
