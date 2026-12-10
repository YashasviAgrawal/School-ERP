ALTER TABLE "devices" ADD COLUMN "fingerprint_id" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "fingerprint_key" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "fingerprint_counter" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "fingerprint_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "webauthn_challenge" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "webauthn_challenge_at" timestamp with time zone;