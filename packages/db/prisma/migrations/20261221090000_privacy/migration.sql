-- Privacy under India's DPDP Act 2023. Parents' acceptance of the privacy
-- notice (by version), a log of staff opening a child's record, and families'
-- requests for a copy of their data, a correction or deletion, with the
-- school's answer. A student whose details were deleted keeps the rows the
-- law needs (fee receipts, the certificate register) under "erased_at".
-- The school's privacy contact (name, phone, email) is named in the notice.
-- The new permission privacy.manage goes to every school's school admin and
-- principal roles.

-- CreateEnum
CREATE TYPE "data_request_kind" AS ENUM ('copy', 'correct', 'erase');

-- CreateEnum
CREATE TYPE "data_request_status" AS ENUM ('open', 'working', 'done', 'declined');

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "erased_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "privacy_contact" JSONB;

-- CreateTable
CREATE TABLE "privacy_consents" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "device" TEXT,

    CONSTRAINT "privacy_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_access_log" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "user_id" UUID,
    "actor_name" TEXT NOT NULL,
    "role_name" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "ip" TEXT,
    "request_id" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_requests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "kind" "data_request_kind" NOT NULL,
    "status" "data_request_status" NOT NULL DEFAULT 'open',
    "requested_by_id" UUID NOT NULL,
    "details" TEXT,
    "reply" TEXT,
    "handled_by_name" TEXT,
    "handled_at" TIMESTAMPTZ(3),
    "file_id" UUID,
    "expires_at" TIMESTAMPTZ(3),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "privacy_consents_school_id_id_key" ON "privacy_consents"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "privacy_consents_school_id_user_id_version_key" ON "privacy_consents"("school_id", "user_id", "version");

-- CreateIndex
CREATE INDEX "record_access_log_school_id_student_id_at_idx" ON "record_access_log"("school_id", "student_id", "at" DESC);

-- CreateIndex
CREATE INDEX "record_access_log_school_id_user_id_at_idx" ON "record_access_log"("school_id", "user_id", "at" DESC);

-- CreateIndex
CREATE INDEX "record_access_log_school_id_at_idx" ON "record_access_log"("school_id", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "record_access_log_school_id_id_key" ON "record_access_log"("school_id", "id");

-- CreateIndex
CREATE INDEX "data_requests_school_id_status_created_at_idx" ON "data_requests"("school_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "data_requests_school_id_student_id_idx" ON "data_requests"("school_id", "student_id");

-- CreateIndex
CREATE INDEX "data_requests_school_id_requested_by_id_idx" ON "data_requests"("school_id", "requested_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "data_requests_school_id_id_key" ON "data_requests"("school_id", "id");

-- AddForeignKey
ALTER TABLE "privacy_consents" ADD CONSTRAINT "privacy_consents_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "privacy_consents" ADD CONSTRAINT "privacy_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "record_access_log" ADD CONSTRAINT "record_access_log_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "record_access_log" ADD CONSTRAINT "record_access_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- States the API relies on
ALTER TABLE "record_access_log" ADD CONSTRAINT "record_access_log_area_check" CHECK ("area" IN ('profile', 'documents', 'fees', 'marks', 'report_card'));
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_answer_check" CHECK ("status" IN ('open', 'working') OR "handled_at" IS NOT NULL);
ALTER TABLE "data_requests" ADD CONSTRAINT "data_requests_declined_check" CHECK ("status" <> 'declined' OR "reply" IS NOT NULL);

SELECT erp_secure_school_tables();

-- privacy.manage for the school admin and the principal of every school
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'privacy.manage', 'all'
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'principal')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
