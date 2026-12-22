-- Class tests (the design's "Test"): a teacher's test for one section and subject, its marks on a mark sheet like an exam paper's.

-- AlterTable
ALTER TABLE "mark_sheets" ADD COLUMN     "test_id" UUID,
ALTER COLUMN "paper_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "test_results" TEXT NOT NULL DEFAULT 'teacher';

-- CreateTable
CREATE TABLE "class_tests" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "max_marks" DOUBLE PRECISION NOT NULL,
    "pass_marks" DOUBLE PRECISION,
    "syllabus" TEXT,
    "created_by" UUID,
    "created_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_tests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_tests_school_id_section_id_date_idx" ON "class_tests"("school_id", "section_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "class_tests_school_id_id_key" ON "class_tests"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "class_tests_school_id_section_id_subject_id_name_key" ON "class_tests"("school_id", "section_id", "subject_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "mark_sheets_school_id_test_id_key" ON "mark_sheets"("school_id", "test_id");

-- AddForeignKey
ALTER TABLE "class_tests" ADD CONSTRAINT "class_tests_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "class_tests" ADD CONSTRAINT "class_tests_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "class_tests" ADD CONSTRAINT "class_tests_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "mark_sheets" ADD CONSTRAINT "mark_sheets_school_id_test_id_fkey" FOREIGN KEY ("school_id", "test_id") REFERENCES "class_tests"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- A sheet is an exam paper's or a class test's, never both or neither
ALTER TABLE "mark_sheets" ADD CONSTRAINT "mark_sheets_paper_or_test" CHECK (("paper_id" IS NULL) <> ("test_id" IS NULL));

-- A test is out of something, and its pass mark (if any) fits in it
ALTER TABLE "class_tests" ADD CONSTRAINT "class_tests_marks" CHECK ("max_marks" > 0 AND ("pass_marks" IS NULL OR ("pass_marks" >= 0 AND "pass_marks" <= "max_marks")));

-- the new table is a school table: row-level security like every other
SELECT erp_secure_school_tables();

-- Who sets class tests (the design's "Create a class test"): the school admin and
-- principal for any section, teachers for the subjects they teach and the sections
-- they are class teacher of (one school at a time: row-level security applies to the owner too)
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'tests.manage',
           (CASE WHEN r.key = 'teacher' THEN 'assigned' ELSE 'all' END)::grant_scope
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'principal', 'teacher')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
