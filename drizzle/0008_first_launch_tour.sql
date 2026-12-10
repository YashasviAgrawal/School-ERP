ALTER TABLE "users" DROP COLUMN "tour_completed_at";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "tours_seen" text[] DEFAULT '{}' NOT NULL;