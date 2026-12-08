import { index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createdAt } from "@/server/db/columns";

/** Submit actions take an idempotency key, so a retry on a weak network never submits twice. */
export const idempotencyKeys = pgTable("idempotency_keys", {
  key: text().primaryKey(),
  userId: text().notNull(),
  route: text().notNull(),
  statusCode: integer().notNull(),
  response: jsonb(),
  createdAt: createdAt(),
});

/** Sliding-window rate limiting (OTP sends, password attempts). */
export const rateLimitHits = pgTable(
  "rate_limit_hits",
  {
    bucket: text().notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.bucket, t.at)],
);
