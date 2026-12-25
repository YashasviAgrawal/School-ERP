-- Lock 2 of the tech plan: the database itself keeps each school's rows apart.
--
-- erp_current_school(): the school this transaction works for, set by the API
-- and worker with set_config('app.school_id', <id>, true). Not set means NULL,
-- and NULL matches no row.
CREATE OR REPLACE FUNCTION erp_current_school() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.school_id', true), '')::uuid $$;

-- erp_secure_school_tables(): for every table with a school_id column,
-- ENABLE and FORCE row-level security (FORCE applies it to the owner too) and
-- (re)create one policy: a row is visible and writable only when its
-- school_id is the transaction's school. The read-only report role may read
-- every school (all-schools reports in the console). Then the grants:
-- the app role reads and writes data but cannot change or remove audit rows
-- and cannot see migrations; the report role only reads.
-- Safe to run again; scripts/rls.ts runs it after every deploy, and any
-- migration that adds a school table ends with SELECT erp_secure_school_tables().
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
    REVOKE SELECT ON platform_users FROM erp_report;
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
      REVOKE ALL ON _prisma_migrations FROM erp_report;
    END IF;
  END IF;

  RETURN n;
END
$fn$;

SELECT erp_secure_school_tables();
