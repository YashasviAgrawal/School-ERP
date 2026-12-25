-- Module 7: wings with bell timings, the weekly timetable, holidays and
-- daily attendance. Links that don't cascade (a class's wing, a timetable
-- cell's subject and teacher) are checked at commit, like Module 5's.

-- CreateEnum
CREATE TYPE "attendance_status" AS ENUM ('present', 'absent', 'late', 'leave');

-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "bell_schedule_id" UUID;

-- CreateTable
CREATE TABLE "bell_schedules" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bell_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bell_periods" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "schedule_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "period_no" INTEGER,
    "label" TEXT,
    "start_min" INTEGER NOT NULL,
    "end_min" INTEGER NOT NULL,

    CONSTRAINT "bell_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timetable_slots" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "day" INTEGER NOT NULL,
    "period_no" INTEGER NOT NULL,
    "subject_id" UUID,
    "membership_id" UUID,
    "label" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "timetable_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "class_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_days" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "present" INTEGER NOT NULL DEFAULT 0,
    "absent" INTEGER NOT NULL DEFAULT 0,
    "late" INTEGER NOT NULL DEFAULT 0,
    "leave" INTEGER NOT NULL DEFAULT 0,
    "marked_by" UUID,
    "marked_by_name" TEXT,
    "marked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ(3),

    CONSTRAINT "attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "attendance_status" NOT NULL,
    "note" TEXT,
    "marked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "alerted_at" TIMESTAMPTZ(3),

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bell_schedules_school_id_id_key" ON "bell_schedules"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "bell_schedules_school_id_session_id_name_key" ON "bell_schedules"("school_id", "session_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "bell_periods_school_id_id_key" ON "bell_periods"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "bell_periods_school_id_schedule_id_position_key" ON "bell_periods"("school_id", "schedule_id", "position");

-- CreateIndex
CREATE INDEX "timetable_slots_school_id_membership_id_idx" ON "timetable_slots"("school_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "timetable_slots_school_id_id_key" ON "timetable_slots"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "timetable_slots_school_id_section_id_day_period_no_key" ON "timetable_slots"("school_id", "section_id", "day", "period_no");

-- CreateIndex
CREATE INDEX "holidays_school_id_starts_on_idx" ON "holidays"("school_id", "starts_on");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_school_id_id_key" ON "holidays"("school_id", "id");

-- CreateIndex
CREATE INDEX "attendance_days_school_id_date_idx" ON "attendance_days"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_school_id_id_key" ON "attendance_days"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_days_school_id_section_id_date_key" ON "attendance_days"("school_id", "section_id", "date");

-- CreateIndex
CREATE INDEX "attendance_records_school_id_section_id_date_idx" ON "attendance_records"("school_id", "section_id", "date");

-- CreateIndex
CREATE INDEX "attendance_records_school_id_day_id_idx" ON "attendance_records"("school_id", "day_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_school_id_id_key" ON "attendance_records"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_school_id_student_id_date_key" ON "attendance_records"("school_id", "student_id", "date");

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_school_id_bell_schedule_id_fkey" FOREIGN KEY ("school_id", "bell_schedule_id") REFERENCES "bell_schedules"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "bell_schedules" ADD CONSTRAINT "bell_schedules_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "bell_periods" ADD CONSTRAINT "bell_periods_school_id_schedule_id_fkey" FOREIGN KEY ("school_id", "schedule_id") REFERENCES "bell_schedules"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "timetable_slots" ADD CONSTRAINT "timetable_slots_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "timetable_slots" ADD CONSTRAINT "timetable_slots_school_id_subject_id_fkey" FOREIGN KEY ("school_id", "subject_id") REFERENCES "subjects"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "timetable_slots" ADD CONSTRAINT "timetable_slots_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_school_id_day_id_fkey" FOREIGN KEY ("school_id", "day_id") REFERENCES "attendance_days"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Rules the database keeps by itself
ALTER TABLE "bell_schedules" ADD CONSTRAINT "bell_schedules_days_check"
  CHECK (cardinality("days") > 0 AND "days" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]);
ALTER TABLE "bell_periods" ADD CONSTRAINT "bell_periods_kind_check" CHECK ("kind" IN ('period', 'break', 'assembly'));
ALTER TABLE "bell_periods" ADD CONSTRAINT "bell_periods_number_check" CHECK (("kind" = 'period') = ("period_no" IS NOT NULL) AND ("period_no" IS NULL OR "period_no" >= 1));
ALTER TABLE "bell_periods" ADD CONSTRAINT "bell_periods_time_check" CHECK ("start_min" >= 0 AND "end_min" <= 1440 AND "end_min" > "start_min");
CREATE UNIQUE INDEX "bell_periods_school_id_schedule_id_period_no_key" ON "bell_periods"("school_id", "schedule_id", "period_no");
ALTER TABLE "timetable_slots" ADD CONSTRAINT "timetable_slots_day_check" CHECK ("day" BETWEEN 1 AND 7 AND "period_no" >= 1);
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_dates_check" CHECK ("ends_on" >= "starts_on");
ALTER TABLE "attendance_days" ADD CONSTRAINT "attendance_days_counts_check" CHECK ("present" >= 0 AND "absent" >= 0 AND "late" >= 0 AND "leave" >= 0);

-- the absences still to tell parents about: the every-minute sweep reads only these
CREATE INDEX "attendance_records_alert_due_idx" ON "attendance_records"("school_id", "date") WHERE "status" = 'absent' AND "alerted_at" IS NULL;

SELECT erp_secure_school_tables();
