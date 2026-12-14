ALTER TABLE "devices" ADD COLUMN "push_kind" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "push_keys" jsonb;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "push_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "body" text;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "audience" text;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "notification_id" uuid;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD COLUMN "urgent" boolean DEFAULT false NOT NULL;