-- Cover for an absent teacher (the design's "substitution"): who is away on a day, and who takes each of their periods.

-- CreateTable
CREATE TABLE "staff_absences" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "reason" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "staff_absences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "period_covers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "absence_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "section_id" UUID NOT NULL,
    "period_no" INTEGER NOT NULL,
    "cover_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "period_covers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_absences_school_id_date_idx" ON "staff_absences"("school_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "staff_absences_school_id_id_key" ON "staff_absences"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_absences_school_id_membership_id_date_key" ON "staff_absences"("school_id", "membership_id", "date");

-- CreateIndex
CREATE INDEX "period_covers_school_id_cover_id_date_idx" ON "period_covers"("school_id", "cover_id", "date");

-- CreateIndex
CREATE INDEX "period_covers_school_id_absence_id_idx" ON "period_covers"("school_id", "absence_id");

-- CreateIndex
CREATE UNIQUE INDEX "period_covers_school_id_id_key" ON "period_covers"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "period_covers_school_id_section_id_date_period_no_key" ON "period_covers"("school_id", "section_id", "date", "period_no");

-- AddForeignKey
ALTER TABLE "staff_absences" ADD CONSTRAINT "staff_absences_school_id_membership_id_fkey" FOREIGN KEY ("school_id", "membership_id") REFERENCES "memberships"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "period_covers" ADD CONSTRAINT "period_covers_school_id_absence_id_fkey" FOREIGN KEY ("school_id", "absence_id") REFERENCES "staff_absences"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "period_covers" ADD CONSTRAINT "period_covers_school_id_section_id_fkey" FOREIGN KEY ("school_id", "section_id") REFERENCES "sections"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "period_covers" ADD CONSTRAINT "period_covers_school_id_cover_id_fkey" FOREIGN KEY ("school_id", "cover_id") REFERENCES "memberships"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- a period of the timetable (1, 2, 3…), or 0 for the section's morning register
ALTER TABLE "period_covers" ADD CONSTRAINT "period_covers_period" CHECK ("period_no" >= 0);
ALTER TABLE "staff_absences" ADD CONSTRAINT "staff_absences_reason" CHECK ("reason" IS NULL OR length("reason") BETWEEN 1 AND 80);

-- the new tables are school tables: row-level security like every other
SELECT erp_secure_school_tables();
