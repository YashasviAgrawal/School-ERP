CREATE TABLE "fee_amounts" (
	"school_id" uuid NOT NULL,
	"structure_id" uuid NOT NULL,
	"instalment_id" uuid NOT NULL,
	"head_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	CONSTRAINT "fee_amounts_instalment_id_head_id_pk" PRIMARY KEY("instalment_id","head_id"),
	CONSTRAINT "fee_amounts_positive" CHECK ("fee_amounts"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "fee_concessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mode" text NOT NULL,
	"value" integer NOT NULL,
	"head_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_concessions_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "fee_concessions_name_uq" UNIQUE("school_id","name"),
	CONSTRAINT "fee_concessions_value" CHECK ("fee_concessions"."value" > 0 AND ("fee_concessions"."mode" = 'amount' OR "fee_concessions"."value" <= 100))
);
--> statement-breakpoint
CREATE TABLE "fee_fine_waivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"instalment_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"reason" text NOT NULL,
	"waived_by" uuid,
	"waived_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_fine_waivers_amount" CHECK ("fee_fine_waivers"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "fee_gateways" (
	"school_id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"key_id" text,
	"key_secret_enc" text,
	"webhook_secret_enc" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"updated_by_name" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_heads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"applies" text DEFAULT 'all' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_heads_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "fee_heads_name_uq" UNIQUE("school_id","name")
);
--> statement-breakpoint
CREATE TABLE "fee_instalments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"structure_id" uuid NOT NULL,
	"name" text NOT NULL,
	"due_date" date NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_instalments_school_id_uq" UNIQUE("school_id","id")
);
--> statement-breakpoint
CREATE TABLE "fee_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"user_id" uuid,
	"user_name" text NOT NULL,
	"amount" integer NOT NULL,
	"lines" jsonb NOT NULL,
	"provider" text NOT NULL,
	"provider_order_id" text,
	"provider_payment_id" text,
	"status" text DEFAULT 'created' NOT NULL,
	"payment_id" uuid,
	"error" text,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_orders_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "fee_orders_amount" CHECK ("fee_orders"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "fee_payment_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"instalment_id" uuid NOT NULL,
	"head_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	CONSTRAINT "fee_payment_lines_amount" CHECK ("fee_payment_lines"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "fee_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"receipt_no" text NOT NULL,
	"amount" integer NOT NULL,
	"mode" text NOT NULL,
	"reference" text,
	"paid_on" date NOT NULL,
	"source" text NOT NULL,
	"order_id" uuid,
	"note" text,
	"collected_by" uuid,
	"collected_by_name" text NOT NULL,
	"status" text DEFAULT 'paid' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancelled_by_name" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_payments_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "fee_payments_receipt_uq" UNIQUE("school_id","receipt_no"),
	CONSTRAINT "fee_payments_amount" CHECK ("fee_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "fee_receipt_counters" (
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"last_no" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "fee_receipt_counters_school_id_session_id_pk" PRIMARY KEY("school_id","session_id")
);
--> statement-breakpoint
CREATE TABLE "fee_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"instalment_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"sent_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_structures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"class_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_structures_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "fee_structures_class_uq" UNIQUE("session_id","class_id")
);
--> statement-breakpoint
CREATE TABLE "fee_student_concessions" (
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"concession_id" uuid NOT NULL,
	"note" text,
	"granted_by" uuid,
	"granted_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_student_concessions_session_id_student_id_concession_id_pk" PRIMARY KEY("session_id","student_id","concession_id")
);
--> statement-breakpoint
CREATE TABLE "fee_student_heads" (
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"head_id" uuid NOT NULL,
	"amount" integer,
	"note" text,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_student_heads_session_id_student_id_head_id_pk" PRIMARY KEY("session_id","student_id","head_id"),
	CONSTRAINT "fee_student_heads_amount" CHECK ("fee_student_heads"."amount" IS NULL OR "fee_student_heads"."amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fee_amounts_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fk_fee_amounts_structure" FOREIGN KEY ("school_id","structure_id") REFERENCES "public"."fee_structures"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fk_fee_amounts_instalment" FOREIGN KEY ("school_id","instalment_id") REFERENCES "public"."fee_instalments"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_amounts" ADD CONSTRAINT "fk_fee_amounts_head" FOREIGN KEY ("school_id","head_id") REFERENCES "public"."fee_heads"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_concessions" ADD CONSTRAINT "fee_concessions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_fine_waivers" ADD CONSTRAINT "fee_fine_waivers_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_fine_waivers" ADD CONSTRAINT "fee_fine_waivers_waived_by_users_id_fk" FOREIGN KEY ("waived_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_fine_waivers" ADD CONSTRAINT "fk_fee_waivers_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_fine_waivers" ADD CONSTRAINT "fk_fee_waivers_instalment" FOREIGN KEY ("school_id","instalment_id") REFERENCES "public"."fee_instalments"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_gateways" ADD CONSTRAINT "fee_gateways_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_gateways" ADD CONSTRAINT "fee_gateways_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_heads" ADD CONSTRAINT "fee_heads_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_instalments" ADD CONSTRAINT "fee_instalments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_instalments" ADD CONSTRAINT "fk_fee_instalments_structure" FOREIGN KEY ("school_id","structure_id") REFERENCES "public"."fee_structures"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_orders" ADD CONSTRAINT "fee_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_orders" ADD CONSTRAINT "fk_fee_orders_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_orders" ADD CONSTRAINT "fk_fee_orders_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payment_lines" ADD CONSTRAINT "fee_payment_lines_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payment_lines" ADD CONSTRAINT "fk_fee_lines_payment" FOREIGN KEY ("school_id","payment_id") REFERENCES "public"."fee_payments"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payment_lines" ADD CONSTRAINT "fk_fee_lines_instalment" FOREIGN KEY ("school_id","instalment_id") REFERENCES "public"."fee_instalments"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payment_lines" ADD CONSTRAINT "fk_fee_lines_head" FOREIGN KEY ("school_id","head_id") REFERENCES "public"."fee_heads"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_collected_by_users_id_fk" FOREIGN KEY ("collected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fk_fee_payments_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD CONSTRAINT "fk_fee_payments_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_receipt_counters" ADD CONSTRAINT "fee_receipt_counters_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_receipt_counters" ADD CONSTRAINT "fk_fee_counters_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fee_reminders_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fee_reminders_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fk_fee_reminders_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_reminders" ADD CONSTRAINT "fk_fee_reminders_instalment" FOREIGN KEY ("school_id","instalment_id") REFERENCES "public"."fee_instalments"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_structures" ADD CONSTRAINT "fee_structures_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_structures" ADD CONSTRAINT "fk_fee_structures_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_structures" ADD CONSTRAINT "fk_fee_structures_class" FOREIGN KEY ("school_id","class_id") REFERENCES "public"."classes"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fee_student_concessions_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fee_student_concessions_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fk_fee_sc_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fk_fee_sc_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_concessions" ADD CONSTRAINT "fk_fee_sc_concession" FOREIGN KEY ("school_id","concession_id") REFERENCES "public"."fee_concessions"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fee_student_heads_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fk_fee_student_heads_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fk_fee_student_heads_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_student_heads" ADD CONSTRAINT "fk_fee_student_heads_head" FOREIGN KEY ("school_id","head_id") REFERENCES "public"."fee_heads"("school_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_amounts_structure_idx" ON "fee_amounts" USING btree ("structure_id");--> statement-breakpoint
CREATE INDEX "fee_fine_waivers_student_idx" ON "fee_fine_waivers" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_heads_one_late_fine" ON "fee_heads" USING btree ("school_id") WHERE kind = 'late_fine';--> statement-breakpoint
CREATE INDEX "fee_instalments_structure_idx" ON "fee_instalments" USING btree ("structure_id","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_orders_provider_uq" ON "fee_orders" USING btree ("provider","provider_order_id") WHERE provider_order_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "fee_orders_student_idx" ON "fee_orders" USING btree ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "fee_orders_open_idx" ON "fee_orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "fee_payment_lines_payment_idx" ON "fee_payment_lines" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "fee_payment_lines_instalment_idx" ON "fee_payment_lines" USING btree ("instalment_id","head_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_payments_order_uq" ON "fee_payments" USING btree ("order_id") WHERE order_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "fee_payments_student_idx" ON "fee_payments" USING btree ("student_id","session_id");--> statement-breakpoint
CREATE INDEX "fee_payments_day_idx" ON "fee_payments" USING btree ("school_id","paid_on");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_reminders_once" ON "fee_reminders" USING btree ("student_id","instalment_id","kind") WHERE kind <> 'manual';--> statement-breakpoint
CREATE INDEX "fee_reminders_school_idx" ON "fee_reminders" USING btree ("school_id","created_at");--> statement-breakpoint
-- Schools that already exist get what a new school is given: the fee permissions on the
-- School admin role, and an Accountant role (Principal always holds every permission).
SELECT set_config('app.platform', 'on', true);--> statement-breakpoint
INSERT INTO "role_permissions" ("school_id", "role_id", "permission_key", "scope")
SELECT r.school_id, r.id, k.key, 'school'
FROM "roles" r
CROSS JOIN (VALUES ('fees.view'), ('fees.collect'), ('fees.manage'), ('fees.concession'), ('fees.cancel')) AS k(key)
WHERE r.system_key = 'school_admin'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "roles" ("school_id", "name", "description", "color", "is_system", "system_key")
SELECT s.id, 'Accountant', 'Fee structures, collection, receipts and dues.', '#0891b2', true, 'accountant'
FROM "schools" s
WHERE NOT EXISTS (SELECT 1 FROM "roles" r WHERE r.school_id = s.id AND (r.system_key = 'accountant' OR r.name = 'Accountant'));--> statement-breakpoint
INSERT INTO "role_permissions" ("school_id", "role_id", "permission_key", "scope")
SELECT r.school_id, r.id, k.key, 'school'
FROM "roles" r
CROSS JOIN (VALUES ('fees.view'), ('fees.collect'), ('fees.manage'), ('students.view'), ('calendar.view')) AS k(key)
WHERE r.system_key = 'accountant'
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp WHERE rp.role_id = r.id)
ON CONFLICT DO NOTHING;
