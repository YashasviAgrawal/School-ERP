-- Module 8: shared syllabus templates (global, no school), each school's
-- own syllabus per class and subject with planned weeks per chapter, the
-- teachers' daily log of what each period covered, and homework. Links that
-- don't cascade (a subject, a teacher, a taught topic, a homework's log or
-- file) are checked at commit, like Module 5's.

-- CreateTable
CREATE TABLE "syllabus_templates" (
    "id" UUID NOT NULL,
    "board" TEXT NOT NULL,
    "class_name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "syllabus_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_template_chapters" (
    "id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "unit" TEXT,
    "title" TEXT NOT NULL,
    "weeks" DOUBLE PRECISION NOT NULL DEFAULT 2,

    CONSTRAINT "syllabus_template_chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_template_topics" (
    "id" UUID NOT NULL,
    "chapter_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "syllabus_template_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabi" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "template_id" UUID,
    "starts_on" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "syllabi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_chapters" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "syllabus_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "unit" TEXT,
    "title" TEXT NOT NULL,
    "weeks" DOUBLE PRECISION NOT NULL DEFAULT 2,

    CONSTRAINT "syllabus_chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "syllabus_topics" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "chapter_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "syllabus_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_logs" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "subject_id" UUID,
    "date" DATE NOT NULL,
    "period_no" INTEGER,
    "membership_id" UUID,
    "teacher_name" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lesson_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_topics" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "log_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,
    "finished" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "lesson_topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homework" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "subject_id" UUID,
    "log_id" UUID,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "set_on" DATE NOT NULL,
    "due_on" DATE,
    "membership_id" UUID,
    "set_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "homework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "homework_attachments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "homework_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "homework_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_templates_board_class_name_subject_title_key" ON "syllabus_templates"("board", "class_name", "subject", "title");

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_template_chapters_template_id_position_key" ON "syllabus_template_chapters"("template_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_template_topics_chapter_id_position_key" ON "syllabus_template_topics"("chapter_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "syllabi_school_id_id_key" ON "syllabi"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "syllabi_school_id_class_id_subject_id_key" ON "syllabi"("school_id", "class_id", "subject_id");

-- CreateIndex
CREATE INDEX "syllabus_chapters_school_id_syllabus_id_position_idx" ON "syllabus_chapters"("school_id", "syllabus_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_chapters_school_id_id_key" ON "syllabus_chapters"("school_id", "id");

-- CreateIndex
CREATE INDEX "syllabus_topics_school_id_chapter_id_position_idx" ON "syllabus_topics"("school_id", "chapter_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "syllabus_topics_school_id_id_key" ON "syllabus_topics"("school_id", "id");

-- CreateIndex
CREATE INDEX "lesson_logs_school_id_date_idx" ON "lesson_logs"("school_id", "date");

-- CreateIndex
CREATE INDEX "lesson_logs_school_id_membership_id_date_idx" ON "lesson_logs"("school_id", "membership_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_logs_school_id_id_key" ON "lesson_logs"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_logs_school_id_section_id_date_period_no_key" ON "lesson_logs"("school_id", "section_id", "date", "period_no");

-- CreateIndex
CREATE INDEX "lesson_topics_school_id_section_id_topic_id_idx" ON "lesson_topics"("school_id", "section_id", "topic_id");

-- CreateIndex
CREATE INDEX "lesson_topics_school_id_topic_id_idx" ON "lesson_topics"("school_id", "topic_id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_topics_school_id_id_key" ON "lesson_topics"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_topics_school_id_log_id_topic_id_key" ON "lesson_topics"("school_id", "log_id", "topic_id");

-- CreateIndex
CREATE INDEX "homework_school_id_section_id_set_on_idx" ON "homework"("school_id", "section_id", "set_on");

-- CreateIndex
CREATE INDEX "homework_school_id_log_id_idx" ON "homework"("school_id", "log_id");

-- CreateIndex
CREATE UNIQUE INDEX "homework_school_id_id_key" ON "homework"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "homework_attachments_school_id_id_key" ON "homework_attachments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "homework_attachments_school_id_homework_id_file_id_key" ON "homework_attachments"("school_id", "homework_id", "file_id");

-- AddForeignKey
ALTER TABLE "syllabus_template_chapters" ADD CONSTRAINT "syllabus_template_chapters_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "syllabus_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "syllabus_template_topics" ADD CONSTRAINT "syllabus_template_topics_chapter_id_fkey" FOREIGN KEY ("chapter_id") REFERENCES "syllabus_template_chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "syllabi" ADD CONSTRAINT "syllabi_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "syllabi" ADD CONSTRAINT "syllabi_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "syllabi" ADD CONSTRAINT "syllabi_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "syllabus_templates"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "syllabus_chapters" ADD CONSTRAINT "syllabus_chapters_school_id_syllabus_id_fkey" FOREIGN KEY ("school_id", "syllabus_id") REFERENCES "syllabi"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_school_id_chapter_id_fkey" FOREIGN KEY ("school_id", "chapter_id") REFERENCES "syllabus_chapters"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "lesson_logs" ADD CONSTRAINT "lesson_logs_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "lesson_logs" ADD CONSTRAINT "lesson_logs_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "lesson_logs" ADD CONSTRAINT "lesson_logs_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "lesson_topics" ADD CONSTRAINT "lesson_topics_school_id_log_id_fkey" FOREIGN KEY ("school_id", "log_id") REFERENCES "lesson_logs"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "lesson_topics" ADD CONSTRAINT "lesson_topics_school_id_topic_id_fkey" FOREIGN KEY ("school_id", "topic_id") REFERENCES "syllabus_topics"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_school_id_log_id_fkey" FOREIGN KEY ("school_id", "log_id") REFERENCES "lesson_logs"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "homework_attachments" ADD CONSTRAINT "homework_attachments_school_id_homework_id_fkey" FOREIGN KEY ("school_id", "homework_id") REFERENCES "homework"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "homework_attachments" ADD CONSTRAINT "homework_attachments_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Rules the database keeps by itself
ALTER TABLE "syllabus_template_chapters" ADD CONSTRAINT "syllabus_template_chapters_weeks_check" CHECK ("weeks" > 0 AND "weeks" <= 52 AND "weeks" * 2 = floor("weeks" * 2));
ALTER TABLE "syllabus_chapters" ADD CONSTRAINT "syllabus_chapters_weeks_check" CHECK ("weeks" > 0 AND "weeks" <= 52 AND "weeks" * 2 = floor("weeks" * 2));
ALTER TABLE "lesson_logs" ADD CONSTRAINT "lesson_logs_period_check" CHECK ("period_no" IS NULL OR "period_no" >= 1);
ALTER TABLE "homework" ADD CONSTRAINT "homework_due_check" CHECK ("due_on" IS NULL OR "due_on" >= "set_on");

SELECT erp_secure_school_tables();
