ALTER TABLE roles ADD COLUMN admin_level smallint NOT NULL DEFAULT 0 CHECK(admin_level IN (0,1,2));
UPDATE roles SET name='Admin tổng',admin_level=1 WHERE name='Super Admin';
UPDATE roles SET name='Admin cấp 2',admin_level=2 WHERE name='Admin';
CREATE UNIQUE INDEX roles_unique_admin_level ON roles(admin_level) WHERE admin_level>0;

CREATE TABLE admin_accounts (
  level smallint PRIMARY KEY CHECK(level IN (1,2)),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Fail on conflicting existing administrators rather than silently demoting an account.
INSERT INTO admin_accounts(level,user_id) SELECT r.admin_level,ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.admin_level>0;

CREATE FUNCTION enforce_admin_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_level smallint; new_level smallint;
BEGIN
  IF TG_OP IN ('DELETE','UPDATE') THEN
    SELECT admin_level INTO old_level FROM roles WHERE id=OLD.role_id;
    IF old_level>0 THEN RAISE EXCEPTION 'Protected administrator assignment' USING ERRCODE='23514'; END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    SELECT admin_level INTO new_level FROM roles WHERE id=NEW.role_id;
    IF new_level>0 THEN
      PERFORM pg_advisory_xact_lock(hashtext('kun-admin-roles'));
      INSERT INTO admin_accounts(level,user_id) VALUES(new_level,NEW.user_id);
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER admin_assignment_guard BEFORE INSERT OR UPDATE OR DELETE ON user_roles FOR EACH ROW EXECUTE FUNCTION enforce_admin_assignment();
CREATE TRIGGER admin_registry_immutable BEFORE UPDATE OR DELETE ON admin_accounts FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE FUNCTION protect_root_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.active AND EXISTS(SELECT 1 FROM admin_accounts WHERE level=1 AND user_id=NEW.id) THEN
    RAISE EXCEPTION 'The root administrator must remain active' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER root_account_active BEFORE UPDATE OF active ON users FOR EACH ROW EXECUTE FUNCTION protect_root_account();

CREATE FUNCTION protect_admin_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' AND OLD.admin_level>0 THEN RAISE EXCEPTION 'Protected administrator role' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND (NEW.admin_level<>OLD.admin_level OR (OLD.admin_level>0 AND (NEW.name<>OLD.name OR NEW.scope<>OLD.scope))) THEN
    RAISE EXCEPTION 'Protected administrator role' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER administrator_role_guard BEFORE UPDATE OR DELETE ON roles FOR EACH ROW EXECUTE FUNCTION protect_admin_role();

INSERT INTO permissions(code) VALUES ('admin.roles.manage'),('admin.settings.manage');
INSERT INTO role_permissions(role_id,permission) SELECT r.id,p.code FROM roles r CROSS JOIN permissions p WHERE r.admin_level=1 AND p.code IN ('admin.roles.manage','admin.settings.manage');

CREATE FUNCTION protect_management_permissions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE role_level smallint;
BEGIN
  SELECT admin_level INTO role_level FROM roles WHERE id=NEW.role_id;
  IF (NEW.permission='admin.manage' AND role_level=0) OR (NEW.permission IN ('admin.roles.manage','admin.settings.manage') AND role_level<>1) THEN
    RAISE EXCEPTION 'Management permission reserved for system administrators' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER management_permission_guard BEFORE INSERT OR UPDATE ON role_permissions FOR EACH ROW EXECUTE FUNCTION protect_management_permissions();
UPDATE users SET session_version=session_version+1 WHERE id IN (SELECT user_id FROM admin_accounts);
INSERT INTO audit_logs(action,entity,entity_id,after_data) VALUES ('ADMIN_HIERARCHY_MIGRATION','system','admin-levels','{"root":"Admin tổng","secondary":"Admin cấp 2","maximum_per_level":1}');
