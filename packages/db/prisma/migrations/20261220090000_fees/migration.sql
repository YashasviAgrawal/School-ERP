-- Module 10: fees and fee recovery. Fee heads, each class's plan for its
-- year (instalments with what each head costs in them), heads added for one
-- student (transport), concessions, receipts with their lines (a head of an
-- instalment, or its late fine), late fines let go, parents' online orders,
-- the school's fee settings with its own payment gateway account (secrets
-- sealed), reminders sent and follow-up notes. What a student owes is worked
-- out, never stored. Amounts are whole rupees. Links that don't cascade are
-- checked at commit, like Module 5's.

-- CreateEnum
CREATE TYPE "fee_head_kind" AS ENUM ('tuition', 'transport', 'admission', 'exam', 'activity', 'other');

-- CreateEnum
CREATE TYPE "fee_head_applies" AS ENUM ('all', 'new_admissions', 'opted');

-- CreateEnum
CREATE TYPE "fee_plan_status" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "concession_mode" AS ENUM ('percent', 'amount');

-- CreateEnum
CREATE TYPE "payment_mode" AS ENUM ('cash', 'cheque', 'upi', 'card', 'bank', 'online');

-- CreateEnum
CREATE TYPE "receipt_status" AS ENUM ('paid', 'cancelled');

-- CreateEnum
CREATE TYPE "fee_order_status" AS ENUM ('created', 'paid', 'failed', 'expired');

-- CreateTable
CREATE TABLE "fee_heads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "fee_head_kind" NOT NULL DEFAULT 'tuition',
    "applies" "fee_head_applies" NOT NULL DEFAULT 'all',
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_heads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_plans" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "status" "fee_plan_status" NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "published_at" TIMESTAMPTZ(3),
    "published_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fee_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_instalments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "fee_instalments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_amounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "instalment_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "fee_amounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_student_heads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "head_id" UUID NOT NULL,
    "amount" INTEGER,
    "note" TEXT,
    "added_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_student_heads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_concessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mode" "concession_mode" NOT NULL,
    "value" INTEGER NOT NULL,
    "head_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_concessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_student_concessions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "concession_id" UUID NOT NULL,
    "note" TEXT,
    "granted_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_student_concessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_receipts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "mode" "payment_mode" NOT NULL,
    "reference" TEXT,
    "paid_on" DATE NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'counter',
    "note" TEXT,
    "collected_by" UUID,
    "collected_by_name" TEXT NOT NULL,
    "status" "receipt_status" NOT NULL DEFAULT 'paid',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_name" TEXT,
    "cancel_reason" TEXT,
    "file_status" TEXT NOT NULL DEFAULT 'queued',
    "file_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_receipt_lines" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "instalment_id" UUID NOT NULL,
    "head_id" UUID,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "fee_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_waivers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "instalment_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "waived_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_waivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_orders" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "user_name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "lines" JSONB NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "status" "fee_order_status" NOT NULL DEFAULT 'created',
    "receipt_id" UUID,
    "error" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "late_fine" JSONB NOT NULL DEFAULT '{}',
    "reminders" JSONB NOT NULL DEFAULT '{}',
    "receipt_prefix" TEXT NOT NULL DEFAULT 'R',
    "gateway" TEXT NOT NULL DEFAULT 'off',
    "gateway_key_id" TEXT,
    "gateway_secret_enc" TEXT,
    "gateway_webhook_enc" TEXT,
    "updated_by_name" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fee_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_reminders" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "instalment_id" UUID,
    "kind" TEXT NOT NULL,
    "stage" INTEGER NOT NULL DEFAULT 0,
    "amount" INTEGER NOT NULL,
    "sent_to" INTEGER NOT NULL DEFAULT 0,
    "sent_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_follow_ups" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "promised_on" DATE,
    "by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fee_heads_school_id_id_key" ON "fee_heads"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_heads_school_id_name_key" ON "fee_heads"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "fee_plans_school_id_id_key" ON "fee_plans"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_plans_school_id_class_id_key" ON "fee_plans"("school_id", "class_id");

-- CreateIndex
CREATE INDEX "fee_instalments_school_id_plan_id_due_on_idx" ON "fee_instalments"("school_id", "plan_id", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "fee_instalments_school_id_id_key" ON "fee_instalments"("school_id", "id");

-- CreateIndex
CREATE INDEX "fee_amounts_school_id_head_id_idx" ON "fee_amounts"("school_id", "head_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_amounts_school_id_id_key" ON "fee_amounts"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_amounts_school_id_instalment_id_head_id_key" ON "fee_amounts"("school_id", "instalment_id", "head_id");

-- CreateIndex
CREATE INDEX "fee_student_heads_school_id_student_id_idx" ON "fee_student_heads"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_student_heads_school_id_id_key" ON "fee_student_heads"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_student_heads_school_id_session_id_student_id_head_id_key" ON "fee_student_heads"("school_id", "session_id", "student_id", "head_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_concessions_school_id_id_key" ON "fee_concessions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_concessions_school_id_name_key" ON "fee_concessions"("school_id", "name");

-- CreateIndex
CREATE INDEX "fee_student_concessions_school_id_student_id_idx" ON "fee_student_concessions"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_student_concessions_school_id_id_key" ON "fee_student_concessions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_student_concessions_school_id_session_id_student_id_con_key" ON "fee_student_concessions"("school_id", "session_id", "student_id", "concession_id");

-- CreateIndex
CREATE INDEX "fee_receipts_school_id_student_id_session_id_idx" ON "fee_receipts"("school_id", "student_id", "session_id");

-- CreateIndex
CREATE INDEX "fee_receipts_school_id_paid_on_idx" ON "fee_receipts"("school_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "fee_receipts_school_id_id_key" ON "fee_receipts"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_receipts_school_id_number_key" ON "fee_receipts"("school_id", "number");

-- CreateIndex
CREATE INDEX "fee_receipt_lines_school_id_receipt_id_idx" ON "fee_receipt_lines"("school_id", "receipt_id");

-- CreateIndex
CREATE INDEX "fee_receipt_lines_school_id_instalment_id_idx" ON "fee_receipt_lines"("school_id", "instalment_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_receipt_lines_school_id_id_key" ON "fee_receipt_lines"("school_id", "id");

-- CreateIndex
CREATE INDEX "fee_waivers_school_id_student_id_idx" ON "fee_waivers"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_waivers_school_id_id_key" ON "fee_waivers"("school_id", "id");

-- CreateIndex
CREATE INDEX "fee_orders_school_id_student_id_created_at_idx" ON "fee_orders"("school_id", "student_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "fee_orders_school_id_status_created_at_idx" ON "fee_orders"("school_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fee_orders_school_id_id_key" ON "fee_orders"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_orders_school_id_provider_provider_order_id_key" ON "fee_orders"("school_id", "provider", "provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_settings_school_id_key" ON "fee_settings"("school_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_settings_school_id_id_key" ON "fee_settings"("school_id", "id");

-- CreateIndex
CREATE INDEX "fee_reminders_school_id_created_at_idx" ON "fee_reminders"("school_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "fee_reminders_school_id_id_key" ON "fee_reminders"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_reminders_school_id_student_id_instalment_id_kind_stage_key" ON "fee_reminders"("school_id", "student_id", "instalment_id", "kind", "stage");

-- CreateIndex
CREATE INDEX "fee_follow_ups_school_id_student_id_created_at_idx" ON "fee_follow_ups"("school_id", "student_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "fee_follow_ups_school_id_id_key" ON "fee_follow_ups"("school_id", "id");

-- AddForeignKey
ALTER TABLE "fee_heads" ADD CONSTRAINT "fee_heads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_plans" ADD CONSTRAINT "fee_plans_school_id_class_id_fkey" FOREIGN KEY ("school_id", "class_id") REFERENCES "classes"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_instalments" ADD CONSTRAINT "fee_instalments_school_id_plan_id_fkey" FOREIGN KEY ("school_id", "plan_id") REFERENCES "fee_plans"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fee_amounts_school_id_instalment_id_fkey" FOREIGN KEY ("school_id", "instalment_id") REFERENCES "fee_instalments"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fee_amounts_school_id_head_id_fkey" FOREIGN KEY ("school_id", "head_id") REFERENCES "fee_heads"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_school_id_head_id_fkey" FOREIGN KEY ("school_id", "head_id") REFERENCES "fee_heads"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_concessions" ADD CONSTRAINT "fee_concessions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fee_student_concessions_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fee_student_concessions_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fee_student_concessions_school_id_concession_id_fkey" FOREIGN KEY ("school_id", "concession_id") REFERENCES "fee_concessions"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_receipt_lines" ADD CONSTRAINT "fee_receipt_lines_school_id_receipt_id_fkey" FOREIGN KEY ("school_id", "receipt_id") REFERENCES "fee_receipts"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_receipt_lines" ADD CONSTRAINT "fee_receipt_lines_school_id_instalment_id_fkey" FOREIGN KEY ("school_id", "instalment_id") REFERENCES "fee_instalments"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_receipt_lines" ADD CONSTRAINT "fee_receipt_lines_school_id_head_id_fkey" FOREIGN KEY ("school_id", "head_id") REFERENCES "fee_heads"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_waivers" ADD CONSTRAINT "fee_waivers_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_waivers" ADD CONSTRAINT "fee_waivers_school_id_instalment_id_fkey" FOREIGN KEY ("school_id", "instalment_id") REFERENCES "fee_instalments"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_settings" ADD CONSTRAINT "fee_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fee_reminders_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fee_reminders_school_id_instalment_id_fkey" FOREIGN KEY ("school_id", "instalment_id") REFERENCES "fee_instalments"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_follow_ups" ADD CONSTRAINT "fee_follow_ups_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Amounts and states the API relies on
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fee_amounts_amount_check" CHECK ("amount" > 0 AND "amount" <= 10000000);
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_amount_check" CHECK ("amount" IS NULL OR ("amount" >= 0 AND "amount" <= 10000000));
ALTER TABLE "fee_concessions" ADD CONSTRAINT "fee_concessions_value_check" CHECK ("value" > 0 AND ("mode" = 'amount' OR "value" <= 100));
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_amount_check" CHECK ("amount" > 0);
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_source_check" CHECK ("source" IN ('counter', 'online'));
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_file_status_check" CHECK ("file_status" IN ('queued', 'ready', 'failed'));
ALTER TABLE "fee_receipts" ADD CONSTRAINT "fee_receipts_cancel_check" CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL));
ALTER TABLE "fee_receipt_lines" ADD CONSTRAINT "fee_receipt_lines_amount_check" CHECK ("amount" > 0);
ALTER TABLE "fee_waivers" ADD CONSTRAINT "fee_waivers_amount_check" CHECK ("amount" > 0);
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_amount_check" CHECK ("amount" > 0);
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_provider_check" CHECK ("provider" IN ('test', 'razorpay'));
ALTER TABLE "fee_settings" ADD CONSTRAINT "fee_settings_gateway_check" CHECK ("gateway" IN ('off', 'test', 'razorpay'));
ALTER TABLE "fee_settings" ADD CONSTRAINT "fee_settings_prefix_check" CHECK ("receipt_prefix" ~ '^[A-Z0-9-]{1,12}$');
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fee_reminders_kind_check" CHECK ("kind" IN ('before', 'overdue', 'manual') AND "stage" >= 0 AND "amount" >= 0);

SELECT erp_secure_school_tables();
