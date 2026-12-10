ALTER TABLE "devices" ADD COLUMN "pin_hash" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "pin_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "pin_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "pin_skipped_at" timestamp with time zone;