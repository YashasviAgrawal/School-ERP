-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "leaver_access_days" INTEGER NOT NULL DEFAULT 90;

ALTER TABLE "schools" ADD CONSTRAINT "schools_leaver_access_days_check" CHECK ("leaver_access_days" IN (0, 30, 90, 180, 365));

SELECT erp_secure_school_tables();
