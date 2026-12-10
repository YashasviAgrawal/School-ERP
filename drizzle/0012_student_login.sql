CREATE TABLE "student_logins" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"school_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"password_hash" text,
	"set_by" uuid,
	"set_by_name" text,
	"set_at" timestamp with time zone,
	"turned_off_at" timestamp with time zone,
	"turned_off_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_logins_userId_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "student_logins" ADD CONSTRAINT "student_logins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_logins" ADD CONSTRAINT "student_logins_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_logins" ADD CONSTRAINT "fk_sl_student" FOREIGN KEY ("school_id","student_id") REFERENCES "public"."students"("school_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" DROP COLUMN "portal_password_hash";