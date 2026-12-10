CREATE TABLE "bell_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"schedule_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"period_no" integer,
	"label" text,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	CONSTRAINT "bell_periods_position_uq" UNIQUE("schedule_id","position"),
	CONSTRAINT "bell_periods_kind_ck" CHECK (("bell_periods"."kind" = 'period') = ("bell_periods"."period_no" IS NOT NULL)),
	CONSTRAINT "bell_periods_time_ck" CHECK ("bell_periods"."end_time" > "bell_periods"."start_time")
);
--> statement-breakpoint
CREATE TABLE "bell_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"class_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"days" integer[] DEFAULT '{1,2,3,4,5,6}'::int[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bell_schedules_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "bell_schedules_name_uq" UNIQUE("session_id","name")
);
--> statement-breakpoint
CREATE TABLE "timetable_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"period_no" integer NOT NULL,
	"subject_id" uuid,
	"staff_id" uuid,
	"label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timetable_slots_school_id_uq" UNIQUE("school_id","id"),
	CONSTRAINT "timetable_slots_cell_uq" UNIQUE("section_id","day","period_no"),
	CONSTRAINT "timetable_slots_day_ck" CHECK ("timetable_slots"."day" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE TABLE "diary_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "diary_attachments_file_uq" UNIQUE("entry_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "diary_digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"date" date NOT NULL,
	"families" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diary_digests_day_uq" UNIQUE("school_id","date")
);
--> statement-breakpoint
CREATE TABLE "diary_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"subject_id" uuid,
	"date" date NOT NULL,
	"type" text NOT NULL,
	"body" text NOT NULL,
	"due_date" date,
	"posted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "diary_entries_school_id_uq" UNIQUE("school_id","id")
);
--> statement-breakpoint
CREATE TABLE "diary_seen" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diary_seen_uq" UNIQUE("entry_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "bell_periods" ADD CONSTRAINT "fk_bell_periods_schedule" FOREIGN KEY ("school_id","schedule_id") REFERENCES "public"."bell_schedules"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bell_schedules" ADD CONSTRAINT "fk_bell_schedules_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD CONSTRAINT "fk_timetable_slots_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD CONSTRAINT "fk_timetable_slots_section" FOREIGN KEY ("school_id","section_id") REFERENCES "public"."sections"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD CONSTRAINT "fk_timetable_slots_subject" FOREIGN KEY ("school_id","subject_id") REFERENCES "public"."subjects"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD CONSTRAINT "fk_timetable_slots_staff" FOREIGN KEY ("school_id","staff_id") REFERENCES "public"."staff"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_attachments" ADD CONSTRAINT "diary_attachments_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_attachments" ADD CONSTRAINT "fk_diary_attachments_entry" FOREIGN KEY ("school_id","entry_id") REFERENCES "public"."diary_entries"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_digests" ADD CONSTRAINT "diary_digests_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "diary_entries_posted_by_users_id_fk" FOREIGN KEY ("posted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "fk_diary_entries_session" FOREIGN KEY ("school_id","session_id") REFERENCES "public"."academic_sessions"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "fk_diary_entries_section" FOREIGN KEY ("school_id","section_id") REFERENCES "public"."sections"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_entries" ADD CONSTRAINT "fk_diary_entries_subject" FOREIGN KEY ("school_id","subject_id") REFERENCES "public"."subjects"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_seen" ADD CONSTRAINT "diary_seen_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_seen" ADD CONSTRAINT "fk_diary_seen_entry" FOREIGN KEY ("school_id","entry_id") REFERENCES "public"."diary_entries"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diary_seen" ADD CONSTRAINT "fk_diary_seen_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bell_schedules_session_idx" ON "bell_schedules" USING btree ("school_id","session_id");--> statement-breakpoint
CREATE INDEX "timetable_slots_teacher_idx" ON "timetable_slots" USING btree ("school_id","session_id","staff_id","day");--> statement-breakpoint
CREATE INDEX "diary_entries_section_date_idx" ON "diary_entries" USING btree ("section_id","date");--> statement-breakpoint
CREATE INDEX "diary_entries_school_date_idx" ON "diary_entries" USING btree ("school_id","date");--> statement-breakpoint
CREATE INDEX "diary_entries_poster_idx" ON "diary_entries" USING btree ("school_id","posted_by","date");