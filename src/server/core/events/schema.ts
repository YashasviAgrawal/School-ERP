import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";

/**
 * Transactional outbox: events are written in the same transaction as the
 * change that caused them, so an alert is never lost when a request fails.
 */
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    name: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    status: text({ enum: ["pending", "done", "failed"] }).notNull().default("pending"),
    attempts: integer().notNull().default(0),
    lastError: text(),
    availableAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.status, t.availableAt)],
);
