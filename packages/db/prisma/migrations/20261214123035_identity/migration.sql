-- CreateEnum
CREATE TYPE "audience" AS ENUM ('staff', 'student', 'parent');

-- CreateEnum
CREATE TYPE "grant_scope" AS ENUM ('all', 'assigned');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('active', 'suspended');

-- CreateTable
CREATE TABLE "platform_sessions" (
    "id" UUID NOT NULL,
    "platform_user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "device" TEXT,
    "ip" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "rotated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "password_hash" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'sign_in',
    "code_hash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "key" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "audience" "audience" NOT NULL DEFAULT 'staff',
    "color" TEXT NOT NULL DEFAULT '#4f46e5',
    "editable" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "scope" "grant_scope" NOT NULL DEFAULT 'all',

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "status" "membership_status" NOT NULL DEFAULT 'active',
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "device" TEXT,
    "ip" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "rotated_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" TEXT,
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_logins" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "admission_no" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_logins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_sessions_platform_user_id_idx" ON "platform_sessions"("platform_user_id");

-- CreateIndex
CREATE INDEX "platform_sessions_family_id_idx" ON "platform_sessions"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "otp_codes_phone_created_at_idx" ON "otp_codes"("phone", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "roles_school_id_id_key" ON "roles"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_school_id_name_key" ON "roles"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "roles_school_id_key_key" ON "roles"("school_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_school_id_id_key" ON "role_permissions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_school_id_role_id_permission_key" ON "role_permissions"("school_id", "role_id", "permission");

-- CreateIndex
CREATE INDEX "memberships_school_id_role_id_idx" ON "memberships"("school_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_school_id_id_key" ON "memberships"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_school_id_user_id_role_id_key" ON "memberships"("school_id", "user_id", "role_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_school_id_membership_id_idx" ON "refresh_tokens"("school_id", "membership_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_school_id_family_id_idx" ON "refresh_tokens"("school_id", "family_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_school_id_id_key" ON "refresh_tokens"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "student_logins_school_id_id_key" ON "student_logins"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "student_logins_school_id_admission_no_key" ON "student_logins"("school_id", "admission_no");

-- CreateIndex
CREATE UNIQUE INDEX "student_logins_school_id_user_id_key" ON "student_logins"("school_id", "user_id");

-- AddForeignKey
ALTER TABLE "platform_sessions" ADD CONSTRAINT "platform_sessions_platform_user_id_fkey" FOREIGN KEY ("platform_user_id") REFERENCES "platform_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_school_id_role_id_fkey" FOREIGN KEY ("school_id", "role_id") REFERENCES "roles"("school_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_school_id_role_id_fkey" FOREIGN KEY ("school_id", "role_id") REFERENCES "roles"("school_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_logins" ADD CONSTRAINT "student_logins_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_logins" ADD CONSTRAINT "student_logins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Row-level security for the identity tables
-- ---------------------------------------------------------------------------

-- erp_current_user(): the signed-in person, set with app.user_id.
CREATE OR REPLACE FUNCTION erp_current_user() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- The same function as before, now also keeping password, token and code
-- hashes away from the report role.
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
    IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
      REVOKE ALL ON _prisma_migrations FROM erp_report;
    END IF;
  END IF;

  RETURN n;
END
$fn$;


SELECT erp_secure_school_tables();

-- Signing in happens before a school is chosen: the API then needs the
-- person's own memberships in every school (and those roles' names) to offer
-- the school picker. These two read-only policies allow exactly that, and
-- only while NO school is set (db.user()), so a school transaction still sees
-- its own school's rows and nothing else. test/schema-rules.test.ts allows
-- no other extra policy.
DROP POLICY IF EXISTS own_memberships ON memberships;
CREATE POLICY own_memberships ON memberships FOR SELECT TO erp_app
  USING (erp_current_school() IS NULL AND user_id = erp_current_user());

DROP POLICY IF EXISTS own_roles ON roles;
CREATE POLICY own_roles ON roles FOR SELECT TO erp_app
  USING (erp_current_school() IS NULL AND id IN (SELECT m.role_id FROM memberships m WHERE m.user_id = erp_current_user()));
