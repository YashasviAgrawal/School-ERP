-- Keeping the apps up to date: for each app (the common app or a school's own)
-- and platform, the oldest version that still works and the newest one out.
-- A platform table (no school_id): the platform team sets it in the console.
CREATE TYPE "app_platform" AS ENUM ('android', 'ios', 'web');

CREATE TABLE "app_releases" (
    "id" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "platform" "app_platform" NOT NULL,
    "min_version" TEXT,
    "latest_version" TEXT,
    "store_url" TEXT,
    "note" TEXT,
    "updated_by_id" UUID,
    "updated_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_releases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "app_releases_brand_check" CHECK ("brand" ~ '^[a-z0-9-]{1,40}$'),
    CONSTRAINT "app_releases_min_version_check" CHECK ("min_version" IS NULL OR "min_version" ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
    CONSTRAINT "app_releases_latest_version_check" CHECK ("latest_version" IS NULL OR "latest_version" ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
    CONSTRAINT "app_releases_store_url_check" CHECK ("store_url" IS NULL OR ("store_url" ~ '^https://' AND length("store_url") <= 500)),
    CONSTRAINT "app_releases_note_check" CHECK ("note" IS NULL OR length("note") <= 300)
);

CREATE UNIQUE INDEX "app_releases_brand_platform_key" ON "app_releases"("brand", "platform");

ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The app (and its version) each sign-in on a phone was last renewed from; null for the admin panel.
ALTER TABLE "refresh_tokens" ADD COLUMN "app_brand" TEXT,
ADD COLUMN "app_platform" "app_platform",
ADD COLUMN "app_version" TEXT;

-- The reports role may count sign-ins by app version (never the tokens themselves).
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
    -- which app and version each sign-in was last renewed from, for the console's app versions
    GRANT SELECT (rotated_at, app_brand, app_platform, app_version) ON refresh_tokens TO erp_report;
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
      REVOKE ALL ON _prisma_migrations FROM erp_report;
    END IF;
  END IF;

  RETURN n;
END
$fn$;

SELECT erp_secure_school_tables();
