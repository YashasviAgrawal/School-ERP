-- Money paid beyond a year's fees: refunded to the family, or carried into the next year's fees.
-- CreateEnum
CREATE TYPE "fee_credit_kind" AS ENUM ('refund', 'carry');

-- CreateTable
CREATE TABLE "fee_credits" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" "fee_credit_kind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "to_session_id" UUID,
    "mode" "payment_mode",
    "reference" TEXT,
    "on" DATE NOT NULL,
    "reason" TEXT,
    "by_membership_id" UUID,
    "by_name" TEXT NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by_name" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_credits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fee_credits_school_id_student_id_idx" ON "fee_credits"("school_id", "student_id");

-- CreateIndex
CREATE INDEX "fee_credits_school_id_session_id_idx" ON "fee_credits"("school_id", "session_id");

-- CreateIndex
CREATE INDEX "fee_credits_school_id_to_session_id_idx" ON "fee_credits"("school_id", "to_session_id");

-- CreateIndex
CREATE INDEX "fee_credits_school_id_on_idx" ON "fee_credits"("school_id", "on");

-- CreateIndex
CREATE UNIQUE INDEX "fee_credits_school_id_id_key" ON "fee_credits"("school_id", "id");

-- AddForeignKey
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_school_id_to_session_id_fkey" FOREIGN KEY ("school_id", "to_session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- a refund says how the money went back; a carry says which year it went to
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_amount" CHECK ("amount" > 0);
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_kind_check" CHECK (
  ("kind" = 'refund' AND "mode" IS NOT NULL AND "to_session_id" IS NULL)
  OR ("kind" = 'carry' AND "mode" IS NULL AND "to_session_id" IS NOT NULL AND "to_session_id" <> "session_id")
);
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_reason" CHECK ("reason" IS NULL OR length("reason") BETWEEN 1 AND 200);
ALTER TABLE "fee_credits" ADD CONSTRAINT "fee_credits_cancel_check" CHECK (
  ("cancelled_at" IS NULL AND "cancelled_by_name" IS NULL AND "cancel_reason" IS NULL)
  OR ("cancelled_at" IS NOT NULL AND "cancelled_by_name" IS NOT NULL AND "cancel_reason" IS NOT NULL)
);

-- the new table is a school table: row-level security like every other
SELECT erp_secure_school_tables();

-- Who refunds money paid ahead or carries it into next year: the school admin and the accountant
-- (the roles that can cancel a receipt)
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'fees.refund', 'all'::grant_scope
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'accountant')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
