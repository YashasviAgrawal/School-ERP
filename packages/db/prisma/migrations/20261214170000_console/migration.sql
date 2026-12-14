-- Module 4: the platform console.

-- Temporary passwords (a new school's first admin, a reset by the console or
-- a school admin, a new console team member): the person chooses their own
-- at the next sign-in.
ALTER TABLE "users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "platform_users" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;

-- The console's all-schools reports count people active in the last days from
-- their devices' last use. The report role may read those columns only. The
-- grant lives in erp_secure_school_tables(), which every deploy runs again
-- (a table-level REVOKE there would otherwise wipe a column grant made here).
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
    REVOKE SELECT ON platform_users, platform_sessions, otp_codes, refresh_tokens, student_logins, users FROM erp_report;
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
