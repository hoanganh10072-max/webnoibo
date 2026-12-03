INSERT INTO permissions(code) VALUES ('customers.create_company');

INSERT INTO role_permissions(role_id, permission)
SELECT id, 'customers.create_company' FROM roles WHERE admin_level=0;
