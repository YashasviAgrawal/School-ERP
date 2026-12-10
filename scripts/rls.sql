-- ---------------------------------------------------------------------------
-- Layer 4 of tenant isolation: PostgreSQL row-level security.
-- Re-runnable. Applied by `npm run db:migrate` after every migration, so any
-- new table that has a `school_id` column is protected automatically.
-- ---------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS app;

-- The school the current transaction runs for (set by withTenant()).
CREATE OR REPLACE FUNCTION app.current_school() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.school_id', true), '')::uuid
$$;

-- The logged-in user (used by self-read policies such as guardian links).
CREATE OR REPLACE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- Platform / system scope: platform console (audited) and trusted core jobs.
CREATE OR REPLACE FUNCTION app.is_platform() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.platform', true), 'off') = 'on'
$$;

GRANT USAGE ON SCHEMA app TO vps_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO vps_app;

-- Platform tables that carry a school reference but are not school-owned data.
CREATE TABLE IF NOT EXISTS app.rls_exempt (table_name text PRIMARY KEY);
INSERT INTO app.rls_exempt (table_name) VALUES
  ('app_clients'), ('refresh_tokens'), ('devices'), ('rate_limit_hits')
ON CONFLICT DO NOTHING;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'school_id'
      AND t.table_type = 'BASE TABLE'
      AND c.table_name NOT IN (SELECT table_name FROM app.rls_exempt)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', r.table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', r.table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I
         USING (app.is_platform() OR school_id = app.current_school())
         WITH CHECK (app.is_platform() OR school_id = app.current_school())',
      r.table_name);
  END LOOP;
END $$;

-- A person may always read their own links, across schools. This is what lets
-- the login service and the VPS common app find "my schools" / "my children"
-- before a single school is chosen. Every other read stays school-scoped.
DO $$
BEGIN
  IF to_regclass('public.guardian_links') IS NOT NULL THEN
    DROP POLICY IF EXISTS self_read ON public.guardian_links;
    CREATE POLICY self_read ON public.guardian_links FOR SELECT
      USING (user_id = app.current_user_id());
  END IF;
  IF to_regclass('public.staff') IS NOT NULL THEN
    DROP POLICY IF EXISTS self_read ON public.staff;
    CREATE POLICY self_read ON public.staff FOR SELECT
      USING (user_id = app.current_user_id());
  END IF;
  -- A student login finds its own student (and school) before a school is chosen.
  IF to_regclass('public.student_logins') IS NOT NULL THEN
    DROP POLICY IF EXISTS self_read ON public.student_logins;
    CREATE POLICY self_read ON public.student_logins FOR SELECT
      USING (user_id = app.current_user_id());
  END IF;
  -- A person's own inbox spans every school they belong to (common parent app).
  IF to_regclass('public.notifications') IS NOT NULL THEN
    DROP POLICY IF EXISTS self_read ON public.notifications;
    CREATE POLICY self_read ON public.notifications FOR SELECT
      USING (user_id = app.current_user_id());
    DROP POLICY IF EXISTS self_update ON public.notifications;
    CREATE POLICY self_update ON public.notifications FOR UPDATE
      USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vps_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vps_app;
