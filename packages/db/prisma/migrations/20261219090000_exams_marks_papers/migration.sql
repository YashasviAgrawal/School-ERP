-- Module 9: exams of the year with a paper per class and subject (the date
-- sheet), each section's mark sheet for a paper as it goes from the teacher to
-- the checker to families, marks (a number, or absent or exempt), results
-- released per class, report cards as PDFs, the school's grading scale, and
-- the exam paper engine: a question bank by syllabus chapter, blueprints and
-- the papers drawn from them with their answer keys. Links that don't cascade
-- (a subject, a chapter, a PDF file) are checked at commit, like Module 5's.

-- CreateEnum
CREATE TYPE "mark_sheet_status" AS ENUM ('open', 'submitted', 'checked', 'published');

-- CreateEnum
CREATE TYPE "mark_flag" AS ENUM ('absent', 'exempt');

-- CreateEnum
CREATE TYPE "question_type" AS ENUM ('mcq', 'very_short', 'short', 'long', 'case_based');

-- CreateEnum
CREATE TYPE "difficulty" AS ENUM ('easy', 'medium', 'hard');

-- CreateTable
CREATE TABLE "grading_scales" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "bands" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "grading_scales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exams" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,
    "datesheet_sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_papers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "starts_at" TEXT,
    "ends_at" TEXT,
    "max_marks" DOUBLE PRECISION NOT NULL,
    "pass_marks" DOUBLE PRECISION,
    "syllabus" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_papers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mark_sheets" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "paper_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "status" "mark_sheet_status" NOT NULL DEFAULT 'open',
    "submitted_by" UUID,
    "submitted_by_name" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "checked_by" UUID,
    "checked_by_name" TEXT,
    "checked_at" TIMESTAMPTZ(3),
    "return_note" TEXT,
    "published_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mark_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "sheet_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "value" DOUBLE PRECISION,
    "flag" "mark_flag",
    "entered_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_releases" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "published_by" UUID,
    "published_by_name" TEXT,
    "published_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exam_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_cards" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "file_id" UUID,
    "error" TEXT,
    "made_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "chapter_id" UUID,
    "type" "question_type" NOT NULL,
    "marks" DOUBLE PRECISION NOT NULL,
    "difficulty" "difficulty" NOT NULL,
    "text" TEXT NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "answer" TEXT,
    "created_by" UUID,
    "created_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "paper_blueprints" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 180,
    "instructions" TEXT,
    "sections" JSONB NOT NULL,
    "chapter_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "mix" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "paper_blueprints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generated_papers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "blueprint_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "layout" JSONB NOT NULL,
    "total_marks" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "paper_file_id" UUID,
    "key_file_id" UUID,
    "error" TEXT,
    "created_by" UUID,
    "created_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_papers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "grading_scales_school_id_key" ON "grading_scales"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "grading_scales_school_id_id_key" ON "grading_scales"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "exams_school_id_id_key" ON "exams"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "exams_school_id_session_id_name_key" ON "exams"("school_id", "session_id", "name");

-- CreateIndex
CREATE INDEX "exam_papers_school_id_class_id_date_idx" ON "exam_papers"("school_id", "class_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "exam_papers_school_id_id_key" ON "exam_papers"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_papers_school_id_exam_id_class_id_subject_id_key" ON "exam_papers"("school_id", "exam_id", "class_id", "subject_id");

-- CreateIndex
CREATE INDEX "mark_sheets_school_id_section_id_idx" ON "mark_sheets"("school_id", "section_id");

-- CreateIndex
CREATE UNIQUE INDEX "mark_sheets_school_id_id_key" ON "mark_sheets"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "mark_sheets_school_id_paper_id_section_id_key" ON "mark_sheets"("school_id", "paper_id", "section_id");

-- CreateIndex
CREATE INDEX "marks_school_id_student_id_idx" ON "marks"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "marks_school_id_id_key" ON "marks"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "marks_school_id_sheet_id_student_id_key" ON "marks"("school_id", "sheet_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_releases_school_id_id_key" ON "exam_releases"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_releases_school_id_exam_id_class_id_key" ON "exam_releases"("school_id", "exam_id", "class_id");

-- CreateIndex
CREATE INDEX "report_cards_school_id_student_id_idx" ON "report_cards"("school_id", "student_id");

-- CreateIndex
CREATE INDEX "report_cards_school_id_section_id_idx" ON "report_cards"("school_id", "section_id");

-- CreateIndex
CREATE UNIQUE INDEX "report_cards_school_id_id_key" ON "report_cards"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "report_cards_school_id_exam_id_student_id_key" ON "report_cards"("school_id", "exam_id", "student_id");

-- CreateIndex
CREATE INDEX "questions_school_id_class_id_subject_id_idx" ON "questions"("school_id", "class_id", "subject_id");

-- CreateIndex
CREATE INDEX "questions_school_id_chapter_id_idx" ON "questions"("school_id", "chapter_id");

-- CreateIndex
CREATE UNIQUE INDEX "questions_school_id_id_key" ON "questions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "paper_blueprints_school_id_id_key" ON "paper_blueprints"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "paper_blueprints_school_id_class_id_subject_id_name_key" ON "paper_blueprints"("school_id", "class_id", "subject_id", "name");

-- CreateIndex
CREATE INDEX "generated_papers_school_id_blueprint_id_created_at_idx" ON "generated_papers"("school_id", "blueprint_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "generated_papers_school_id_id_key" ON "generated_papers"("school_id", "id");

-- AddForeignKey
ALTER TABLE "grading_scales" ADD CONSTRAINT "grading_scales_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_school_id_exam_id_fkey" FOREIGN KEY ("school_id", "exam_id") REFERENCES "exams"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "mark_sheets" ADD CONSTRAINT "mark_sheets_school_id_paper_id_fkey" FOREIGN KEY ("school_id", "paper_id") REFERENCES "exam_papers"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "mark_sheets" ADD CONSTRAINT "mark_sheets_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marks" ADD CONSTRAINT "marks_school_id_sheet_id_fkey" FOREIGN KEY ("school_id", "sheet_id") REFERENCES "mark_sheets"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "marks" ADD CONSTRAINT "marks_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_releases" ADD CONSTRAINT "exam_releases_school_id_exam_id_fkey" FOREIGN KEY ("school_id", "exam_id") REFERENCES "exams"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "exam_releases" ADD CONSTRAINT "exam_releases_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "report_cards" ADD CONSTRAINT "report_cards_school_id_exam_id_fkey" FOREIGN KEY ("school_id", "exam_id") REFERENCES "exams"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "report_cards" ADD CONSTRAINT "report_cards_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "report_cards" ADD CONSTRAINT "report_cards_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "report_cards" ADD CONSTRAINT "report_cards_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_school_id_chapter_id_fkey" FOREIGN KEY ("school_id", "chapter_id") REFERENCES "syllabus_chapters"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "paper_blueprints" ADD CONSTRAINT "paper_blueprints_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "paper_blueprints" ADD CONSTRAINT "paper_blueprints_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "generated_papers" ADD CONSTRAINT "generated_papers_school_id_blueprint_id_fkey" FOREIGN KEY ("school_id", "blueprint_id") REFERENCES "paper_blueprints"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "generated_papers" ADD CONSTRAINT "generated_papers_school_id_paper_file_id_fkey" FOREIGN KEY ("school_id", "paper_file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "generated_papers" ADD CONSTRAINT "generated_papers_school_id_key_file_id_fkey" FOREIGN KEY ("school_id", "key_file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Rules the database keeps by itself
ALTER TABLE "exams" ADD CONSTRAINT "exams_weight_check" CHECK ("weight" BETWEEN 0 AND 100);
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_marks_check" CHECK ("max_marks" > 0 AND "max_marks" <= 1000 AND ("pass_marks" IS NULL OR ("pass_marks" >= 0 AND "pass_marks" <= "max_marks")));
ALTER TABLE "exam_papers" ADD CONSTRAINT "exam_papers_times_check" CHECK (("starts_at" IS NULL OR "starts_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND ("ends_at" IS NULL OR "ends_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND ("starts_at" IS NULL OR "ends_at" IS NULL OR "ends_at" > "starts_at"));
ALTER TABLE "marks" ADD CONSTRAINT "marks_value_check" CHECK (("value" IS NULL OR "value" >= 0) AND NOT ("value" IS NOT NULL AND "flag" IS NOT NULL));
ALTER TABLE "questions" ADD CONSTRAINT "questions_marks_check" CHECK ("marks" > 0 AND "marks" <= 100);
ALTER TABLE "paper_blueprints" ADD CONSTRAINT "paper_blueprints_minutes_check" CHECK ("minutes" BETWEEN 10 AND 600);
ALTER TABLE "report_cards" ADD CONSTRAINT "report_cards_status_check" CHECK ("status" IN ('queued', 'ready', 'failed'));
ALTER TABLE "generated_papers" ADD CONSTRAINT "generated_papers_status_check" CHECK ("status" IN ('queued', 'ready', 'failed'));

SELECT erp_secure_school_tables();
