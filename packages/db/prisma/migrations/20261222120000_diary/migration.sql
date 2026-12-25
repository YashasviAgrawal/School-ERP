-- The diary: posts are Homework, Classwork or a Note (a note with no subject is the
-- class teacher's to the whole section); families are told once a day at the
-- school's digest time, or as soon as a post is made; parents may tap "Seen".

-- CreateEnum
CREATE TYPE "diary_kind" AS ENUM ('homework', 'classwork', 'note');

-- AlterTable
ALTER TABLE "homework" ADD COLUMN     "kind" "diary_kind" NOT NULL DEFAULT 'homework',
ADD COLUMN     "told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "diary_digest_at" TEXT DEFAULT '18:00',
ADD COLUMN     "diary_seen" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "homework_seen" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "homework_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homework_seen_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "homework_seen_school_id_id_key" ON "homework_seen"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "homework_seen_school_id_homework_id_student_id_user_id_key" ON "homework_seen"("school_id", "homework_id", "student_id", "user_id");

-- CreateIndex
CREATE INDEX "homework_school_id_told_at_idx" ON "homework"("school_id", "told_at");

-- AddForeignKey
ALTER TABLE "homework_seen" ADD CONSTRAINT "homework_seen_school_id_homework_id_fkey" FOREIGN KEY ("school_id", "homework_id") REFERENCES "homework"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "homework_seen" ADD CONSTRAINT "homework_seen_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "homework_seen" ADD CONSTRAINT "homework_seen_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


SELECT erp_secure_school_tables();

-- Posts made before the digest were sent to families when they were made
-- (one school at a time: row-level security applies to the owner too)
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    UPDATE homework SET told_at = created_at WHERE school_id = s.id AND told_at IS NULL;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
