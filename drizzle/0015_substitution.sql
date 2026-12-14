CREATE TABLE "attendance_covers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"date" date NOT NULL,
	"staff_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_covers_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "attendance_covers_section_date_uq" UNIQUE("section_id","date")
);
--> statement-breakpoint
CREATE TABLE "substitutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"date" date NOT NULL,
	"section_id" uuid NOT NULL,
	"period_no" integer NOT NULL,
	"subject_id" uuid,
	"absent_staff_id" uuid NOT NULL,
	"substitute_staff_id" uuid NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "substitutions_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "substitutions_cell_uq" UNIQUE("section_id","date","period_no"),
	CONSTRAINT "substitutions_not_self_ck" CHECK ("substitutions"."absent_staff_id" <> "substitutions"."substitute_staff_id")
);
--> statement-breakpoint
CREATE TABLE "teacher_absences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_absences_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "teacher_absences_staff_date_uq" UNIQUE("staff_id","date")
);
--> statement-breakpoint
ALTER TABLE "attendance_covers" ADD CONSTRAINT "attendance_covers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_covers" ADD CONSTRAINT "fk_attendance_covers_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_covers" ADD CONSTRAINT "fk_attendance_covers_section" FOREIGN KEY ("school_id","section_id") REFERENCES "public"."sections"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_covers" ADD CONSTRAINT "fk_attendance_covers_staff" FOREIGN KEY ("school_id","staff_id") REFERENCES "public"."staff"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "substitutions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "fk_substitutions_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "fk_substitutions_section" FOREIGN KEY ("school_id","section_id") REFERENCES "public"."sections"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "fk_substitutions_subject" FOREIGN KEY ("school_id","subject_id") REFERENCES "public"."subjects"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "fk_substitutions_absent" FOREIGN KEY ("school_id","absent_staff_id") REFERENCES "public"."staff"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "substitutions" ADD CONSTRAINT "fk_substitutions_substitute" FOREIGN KEY ("school_id","substitute_staff_id") REFERENCES "public"."staff"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_absences" ADD CONSTRAINT "teacher_absences_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_absences" ADD CONSTRAINT "fk_teacher_absences_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_absences" ADD CONSTRAINT "fk_teacher_absences_staff" FOREIGN KEY ("school_id","staff_id") REFERENCES "public"."staff"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_covers_staff_idx" ON "attendance_covers" USING btree ("school_id","staff_id","date");--> statement-breakpoint
CREATE INDEX "substitutions_day_idx" ON "substitutions" USING btree ("school_id","date");--> statement-breakpoint
CREATE INDEX "substitutions_substitute_idx" ON "substitutions" USING btree ("school_id","substitute_staff_id","date");--> statement-breakpoint
CREATE INDEX "teacher_absences_day_idx" ON "teacher_absences" USING btree ("school_id","date");--> statement-breakpoint
-- Schools that already exist: the School admin role arranges substitutions, as it would
-- for a new school (Principal always holds every permission).
SELECT set_config('app.platform', 'on', true);--> statement-breakpoint
INSERT INTO "role_permissions" ("school_id", "role_id", "permission_key", "scope")
SELECT r.school_id, r.id, 'timetable.substitute', 'school'
FROM "roles" r
WHERE r.system_key = 'school_admin'
ON CONFLICT DO NOTHING;
