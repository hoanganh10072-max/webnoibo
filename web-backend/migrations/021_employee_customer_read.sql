INSERT INTO role_permissions(role_id, permission)
SELECT id, 'customers.read' FROM roles WHERE admin_level=0
ON CONFLICT DO NOTHING;
