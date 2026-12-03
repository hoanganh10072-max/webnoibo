-- Run as migration owner AFTER migrations. Set app_password through psql -v, never commit it.
SELECT format('CREATE ROLE kun_app LOGIN PASSWORD %L', :'app_password') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='kun_app') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO kun_app',current_database()) \gexec
GRANT USAGE ON SCHEMA public TO kun_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO kun_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kun_app;
REVOKE UPDATE ON audit_logs,payments,payment_allocations,refunds,refund_allocations,revenue_entries,commission_rules,commission_approvals FROM kun_app;
GRANT DELETE ON sessions,password_resets,user_roles,role_permissions TO kun_app;
GRANT DELETE ON task_status_history,tasks,case_services TO kun_app;
REVOKE ALL ON schema_migrations FROM kun_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
