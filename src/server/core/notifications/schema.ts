import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";

/** In-app inbox. Every notification opens the exact item it is about, on the right child. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    studentId: uuid(),
    audience: text({ enum: ["family", "teacher", "admin"] }).notNull(),
    type: text().notNull(),
    title: text().notNull(),
    body: text(),
    link: text(),
    tone: text({ enum: ["info", "success", "warning", "danger"] }).notNull().default("info"),
    data: jsonb(),
    readAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/** Outgoing push / SMS log (provider adapters write here). */
export const notificationDeliveries = pgTable("notification_deliveries", {
  id: id(),
  schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
  userId: uuid(),
  channel: text({ enum: ["push", "sms", "email"] }).notNull(),
  to: text(),
  message: text().notNull(),
  status: text({ enum: ["queued", "sent", "failed"] }).notNull().default("queued"),
  error: text(),
  createdAt: createdAt(),
});
