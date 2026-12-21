-- Backups (tech plan: a nightly pg_dump to a second region). The dump runs as
-- erp_backup, a login that may read every row and write nothing: it is given
-- the built-in pg_read_all_data role (see infra/postgres/init.sql, or the
-- runbook for RDS) and, here, a read-only policy on every school table, since
-- row-level security is forced even on the tables' owner. No role needs
-- BYPASSRLS, so this works on RDS too. A school table added later gets the
-- policy from erp_secure_school_tables() like the others, and the backup
-- script refuses to run if any school table is missing it.
CREATE OR REPLACE FUNCTION erp_secure_school_tables() RETURNS integer
  LANGUAGE plpgsql
  AS $fn$
DECLARE
  t text;
  n integer := 0;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'school_id' AND NOT a.attisdropped
    WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS school_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY school_isolation ON %I USING (school_id = erp_current_school()) WITH CHECK (school_id = erp_current_school())', t);
    EXECUTE format('DROP POLICY IF EXISTS report_read_all ON %I', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_report') THEN
      EXECUTE format('CREATE POLICY report_read_all ON %I FOR SELECT TO erp_report USING (true)', t);
    END IF;
    EXECUTE format('DROP POLICY IF EXISTS backup_read_all ON %I', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_backup') THEN
      EXECUTE format('CREATE POLICY backup_read_all ON %I FOR SELECT TO erp_backup USING (true)', t);
    END IF;
    n := n + 1;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
    GRANT USAGE ON SCHEMA public TO erp_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO erp_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app;
    REVOKE UPDATE, DELETE ON audit_log, platform_access_log FROM erp_app;
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
      REVOKE ALL ON _prisma_migrations FROM erp_app;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_report') THEN
    GRANT USAGE ON SCHEMA public TO erp_report;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO erp_report;
    -- no password hashes, token hashes or codes for reports; people are counted, not read
    REVOKE SELECT ON platform_users, platform_sessions, otp_codes, refresh_tokens, student_logins, users, push_devices FROM erp_report;
    GRANT SELECT (id, active, last_login_at, created_at) ON users TO erp_report;
    -- who used the app lately, from their devices' last use; never the token
    -- hashes, device names or addresses
    GRANT SELECT (school_id, user_id, membership_id, last_used_at, created_at, revoked_at, expires_at)
      ON refresh_tokens TO erp_report;
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
      REVOKE ALL ON _prisma_migrations FROM erp_report;
    END IF;
  END IF;

  RETURN n;
END
$fn$;

SELECT erp_secure_school_tables();
