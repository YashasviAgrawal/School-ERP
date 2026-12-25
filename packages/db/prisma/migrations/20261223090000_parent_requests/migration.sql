-- Parent requests: a parent raises leave, a meeting, a question, a certificate or a
-- profile correction for a child; leave, meetings and questions go to the class
-- teacher, certificates and corrections to the office. Approved leave is kept by
-- attendance (attendance_leaves), so registers start those days at Leave.
CREATE TYPE "request_kind" AS ENUM ('leave', 'meeting', 'query', 'certificate', 'profile');

-- CreateEnum
CREATE TYPE "request_status" AS ENUM ('submitted', 'in_review', 'approved', 'rejected', 'resolved', 'withdrawn');

-- CreateEnum
CREATE TYPE "request_route" AS ENUM ('class_teacher', 'office');

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "request_kinds" TEXT[] DEFAULT ARRAY['leave', 'meeting', 'query', 'certificate', 'profile']::TEXT[],
ADD COLUMN     "request_remind_hours" INTEGER DEFAULT 48;

-- CreateTable
CREATE TABLE "requests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "kind" "request_kind" NOT NULL,
    "routed_to" "request_route" NOT NULL,
    "status" "request_status" NOT NULL DEFAULT 'submitted',
    "raised_by_id" UUID,
    "raised_by_name" TEXT NOT NULL,
    "client_key" UUID,
    "details" TEXT NOT NULL,
    "from_date" DATE,
    "to_date" DATE,
    "field" TEXT,
    "value" TEXT,
    "certificate" "certificate_kind",
    "meeting_at" TIMESTAMPTZ(3),
    "decided_by_name" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "reminded_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_comments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "author_id" UUID,
    "author_name" TEXT NOT NULL,
    "from_school" BOOLEAN NOT NULL,
    "body" TEXT,
    "status" "request_status",
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_leaves" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT,
    "request_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "requests_school_id_status_created_at_idx" ON "requests"("school_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "requests_school_id_student_id_created_at_idx" ON "requests"("school_id", "student_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "requests_school_id_section_id_status_idx" ON "requests"("school_id", "section_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "requests_school_id_id_key" ON "requests"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "requests_school_id_raised_by_id_client_key_key" ON "requests"("school_id", "raised_by_id", "client_key");

-- CreateIndex
CREATE INDEX "request_comments_school_id_request_id_created_at_idx" ON "request_comments"("school_id", "request_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "request_comments_school_id_id_key" ON "request_comments"("school_id", "id");

-- CreateIndex
CREATE INDEX "attendance_leaves_school_id_student_id_from_date_idx" ON "attendance_leaves"("school_id", "student_id", "from_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_leaves_school_id_id_key" ON "attendance_leaves"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_leaves_school_id_request_id_key" ON "attendance_leaves"("school_id", "request_id");

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_raised_by_id_fkey" FOREIGN KEY ("raised_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_comments" ADD CONSTRAINT "request_comments_school_id_request_id_fkey" FOREIGN KEY ("school_id", "request_id") REFERENCES "requests"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "request_comments" ADD CONSTRAINT "request_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_leaves" ADD CONSTRAINT "attendance_leaves_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


SELECT erp_secure_school_tables();

-- Requests are a module of every plan that exists today (the console can take it out)
INSERT INTO plan_modules (plan_id, module) SELECT id, 'requests' FROM plans ON CONFLICT DO NOTHING;

-- Who handles requests: the school admin, principal and front office for every class,
-- teachers for the sections they are class teacher of (one school at a time:
-- row-level security applies to the owner too)
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'requests.handle',
           (CASE WHEN r.key = 'teacher' THEN 'assigned' ELSE 'all' END)::grant_scope
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'principal', 'front_office', 'teacher')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
