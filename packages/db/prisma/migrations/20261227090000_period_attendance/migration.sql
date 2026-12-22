-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "period_attendance" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "period_rolls" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "period_no" INTEGER NOT NULL,
    "subject" TEXT,
    "present" INTEGER NOT NULL DEFAULT 0,
    "absent" INTEGER NOT NULL DEFAULT 0,
    "late" INTEGER NOT NULL DEFAULT 0,
    "leave" INTEGER NOT NULL DEFAULT 0,
    "taken_by" UUID,
    "taken_by_name" TEXT,
    "taken_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changed_at" TIMESTAMPTZ(3),

    CONSTRAINT "period_rolls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "period_marks" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "roll_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "period_no" INTEGER NOT NULL,
    "status" "attendance_status" NOT NULL,
    "marked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "alerted_at" TIMESTAMPTZ(3),

    CONSTRAINT "period_marks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "period_rolls_school_id_date_idx" ON "period_rolls"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "period_rolls_school_id_id_key" ON "period_rolls"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "period_rolls_school_id_section_id_date_period_no_key" ON "period_rolls"("school_id", "section_id", "date", "period_no");

-- CreateIndex
CREATE INDEX "period_marks_school_id_student_id_date_idx" ON "period_marks"("school_id", "student_id", "date");

-- CreateIndex
CREATE INDEX "period_marks_school_id_date_status_idx" ON "period_marks"("school_id", "date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "period_marks_school_id_id_key" ON "period_marks"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "period_marks_school_id_roll_id_student_id_key" ON "period_marks"("school_id", "roll_id", "student_id");

-- AddForeignKey
ALTER TABLE "period_rolls" ADD CONSTRAINT "period_rolls_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "period_marks" ADD CONSTRAINT "period_marks_school_id_roll_id_fkey" FOREIGN KEY ("school_id", "roll_id") REFERENCES "period_rolls"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "period_marks" ADD CONSTRAINT "period_marks_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- a period of the timetable (1, 2, 3…); the morning register is attendance_days
ALTER TABLE "period_rolls" ADD CONSTRAINT "period_rolls_period" CHECK ("period_no" >= 1);
ALTER TABLE "period_marks" ADD CONSTRAINT "period_marks_period" CHECK ("period_no" >= 1);
-- only those who weren't there are kept: everyone else on the roll was present
ALTER TABLE "period_marks" ADD CONSTRAINT "period_marks_not_present" CHECK ("status" <> 'present');

-- the new tables are school tables: row-level security like every other
SELECT erp_secure_school_tables();
