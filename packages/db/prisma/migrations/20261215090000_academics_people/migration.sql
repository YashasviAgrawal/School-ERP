-- Module 5: academic structure (years, classes, sections, subjects, teachers)
-- and people (students, enrolments, guardians, documents, staff details),
-- numbered certificates and Excel import batches.

-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('upcoming', 'current', 'closed');

-- CreateEnum
CREATE TYPE "subject_kind" AS ENUM ('scholastic', 'co_scholastic');

-- CreateEnum
CREATE TYPE "assignment_kind" AS ENUM ('class_teacher', 'subject_teacher');

-- CreateEnum
CREATE TYPE "gender" AS ENUM ('male', 'female', 'other');

-- CreateEnum
CREATE TYPE "student_status" AS ENUM ('active', 'left', 'tc_issued');

-- CreateEnum
CREATE TYPE "enrolment_status" AS ENUM ('studying', 'promoted', 'detained', 'left');

-- CreateEnum
CREATE TYPE "guardian_relation" AS ENUM ('father', 'mother', 'guardian');

-- CreateEnum
CREATE TYPE "certificate_kind" AS ENUM ('bonafide', 'transfer', 'character');

-- CreateEnum
CREATE TYPE "import_kind" AS ENUM ('students', 'staff');

-- CreateTable
CREATE TABLE "academic_sessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" "session_status" NOT NULL DEFAULT 'upcoming',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "academic_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sections" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "room" TEXT,
    "capacity" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "kind" "subject_kind" NOT NULL DEFAULT 'scholastic',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_subjects" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "periods_per_week" INTEGER,

    CONSTRAINT "class_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_assignments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "kind" "assignment_kind" NOT NULL,
    "subject_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "admission_no" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" "gender",
    "date_of_birth" DATE,
    "admission_date" DATE,
    "blood_group" TEXT,
    "category" TEXT,
    "religion" TEXT,
    "mother_tongue" TEXT,
    "address" TEXT,
    "previous_school" TEXT,
    "status" "student_status" NOT NULL DEFAULT 'active',
    "left_on" DATE,
    "left_reason" TEXT,
    "photo_file_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrolments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "roll_no" INTEGER,
    "status" "enrolment_status" NOT NULL DEFAULT 'studying',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_guardians" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "relation" "guardian_relation" NOT NULL,
    "primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_documents" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "employee_no" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "joined_on" DATE,
    "gender" "gender",
    "date_of_birth" DATE,
    "qualification" TEXT,
    "address" TEXT,
    "photo_file_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_series" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "next" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "number_series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "session_id" UUID,
    "kind" "certificate_kind" NOT NULL,
    "number" TEXT NOT NULL,
    "purpose" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'queued',
    "file_id" UUID,
    "error" TEXT,
    "issued_by" UUID,
    "issued_by_name" TEXT,
    "issued_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "kind" "import_kind" NOT NULL,
    "file_name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'previewed',
    "total_rows" INTEGER NOT NULL,
    "valid_rows" INTEGER NOT NULL,
    "rows" JSONB NOT NULL,
    "result" JSONB,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committed_at" TIMESTAMPTZ(3),

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "academic_sessions_school_id_id_key" ON "academic_sessions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_sessions_school_id_name_key" ON "academic_sessions"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "classes_school_id_id_key" ON "classes"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "classes_school_id_session_id_name_key" ON "classes"("school_id", "session_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "sections_school_id_id_key" ON "sections"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sections_school_id_class_id_name_key" ON "sections"("school_id", "class_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_school_id_id_key" ON "subjects"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_school_id_name_key" ON "subjects"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "class_subjects_school_id_id_key" ON "class_subjects"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "class_subjects_school_id_class_id_subject_id_key" ON "class_subjects"("school_id", "class_id", "subject_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_school_id_membership_id_idx" ON "teacher_assignments"("school_id", "membership_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_school_id_section_id_idx" ON "teacher_assignments"("school_id", "section_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_assignments_school_id_id_key" ON "teacher_assignments"("school_id", "id");

-- CreateIndex
CREATE INDEX "students_school_id_name_idx" ON "students"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_id_key" ON "students"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_admission_no_key" ON "students"("school_id", "admission_no");

-- CreateIndex
CREATE INDEX "enrolments_school_id_section_id_idx" ON "enrolments"("school_id", "section_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_school_id_id_key" ON "enrolments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_school_id_student_id_session_id_key" ON "enrolments"("school_id", "student_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_school_id_section_id_roll_no_key" ON "enrolments"("school_id", "section_id", "roll_no");

-- CreateIndex
CREATE INDEX "student_guardians_school_id_user_id_idx" ON "student_guardians"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_guardians_school_id_id_key" ON "student_guardians"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "student_guardians_school_id_student_id_user_id_key" ON "student_guardians"("school_id", "student_id", "user_id");

-- CreateIndex
CREATE INDEX "student_documents_school_id_student_id_idx" ON "student_documents"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_documents_school_id_id_key" ON "student_documents"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_school_id_id_key" ON "staff_profiles"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_school_id_membership_id_key" ON "staff_profiles"("school_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_school_id_employee_no_key" ON "staff_profiles"("school_id", "employee_no");

-- CreateIndex
CREATE UNIQUE INDEX "number_series_school_id_id_key" ON "number_series"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "number_series_school_id_key_key" ON "number_series"("school_id", "key");

-- CreateIndex
CREATE INDEX "certificates_school_id_student_id_idx" ON "certificates"("school_id", "student_id");

-- CreateIndex
CREATE INDEX "certificates_school_id_issued_at_idx" ON "certificates"("school_id", "issued_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "certificates_school_id_id_key" ON "certificates"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_school_id_number_key" ON "certificates"("school_id", "number");

-- CreateIndex
CREATE INDEX "import_batches_school_id_created_at_idx" ON "import_batches"("school_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "import_batches_school_id_id_key" ON "import_batches"("school_id", "id");

-- AddForeignKey
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_photo_file_id_fkey" FOREIGN KEY ("school_id", "photo_file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_documents" ADD CONSTRAINT "student_documents_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "student_documents" ADD CONSTRAINT "student_documents_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_school_id_photo_file_id_fkey" FOREIGN KEY ("school_id", "photo_file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One current year per school.
CREATE UNIQUE INDEX "academic_sessions_one_current" ON "academic_sessions" ("school_id") WHERE "status" = 'current';
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_dates" CHECK ("ends_on" > "starts_on");

-- One class teacher per section; one teacher per subject per section; a
-- subject teacher names the subject and a class teacher doesn't.
CREATE UNIQUE INDEX "teacher_assignments_one_class_teacher" ON "teacher_assignments" ("school_id", "section_id") WHERE "kind" = 'class_teacher';
CREATE UNIQUE INDEX "teacher_assignments_one_subject_teacher" ON "teacher_assignments" ("school_id", "section_id", "subject_id") WHERE "kind" = 'subject_teacher';
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_subject" CHECK (("kind" = 'subject_teacher') = ("subject_id" IS NOT NULL));

-- One primary guardian per student.
CREATE UNIQUE INDEX "student_guardians_one_primary" ON "student_guardians" ("school_id", "student_id") WHERE "primary";

ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_roll_no" CHECK ("roll_no" IS NULL OR "roll_no" > 0);
ALTER TABLE "sections" ADD CONSTRAINT "sections_capacity" CHECK ("capacity" IS NULL OR "capacity" > 0);
ALTER TABLE "number_series" ADD CONSTRAINT "number_series_next" CHECK ("next" > 0);

-- A year or section that still has enrolments, or a subject a class still
-- teaches, can't be deleted. The check waits for the end of the transaction,
-- so deleting a whole school (which removes all of them together, in no
-- particular order) still works.
ALTER TABLE "enrolments" ALTER CONSTRAINT "enrolments_school_id_session_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "enrolments" ALTER CONSTRAINT "enrolments_school_id_section_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "class_subjects" ALTER CONSTRAINT "class_subjects_school_id_subject_id_fkey" DEFERRABLE INITIALLY DEFERRED;

SELECT erp_secure_school_tables();

-- Every school already on the platform gets the current academic year (April
-- to March), and its default roles get the new "Issue certificates"
-- permission. Row-level security applies to the owner too, so each school is
-- written with its own school set.
DO $$
DECLARE
  s record;
  y integer := CASE WHEN extract(month FROM current_date) >= 4 THEN extract(year FROM current_date)::integer ELSE extract(year FROM current_date)::integer - 1 END;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO academic_sessions (id, school_id, name, starts_on, ends_on, status, updated_at)
    VALUES (gen_random_uuid(), s.id, y || '-' || lpad(((y + 1) % 100)::text, 2, '0'), make_date(y, 4, 1), make_date(y + 1, 3, 31), 'current', now())
    ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'certificates.issue', 'all'
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'principal', 'front_office')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
