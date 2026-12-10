import { boolean, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, emptyTextArray, id, updatedAt } from "@/server/db/columns";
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
  /** push: the alert as the phone shows it, which app it is for, and the inbox item a tap opens */
  title: text(),
  body: text(),
  audience: text({ enum: ["family", "teacher", "admin"] }),
  notificationId: uuid(),
  urgent: boolean().notNull().default(false),
  status: text({ enum: ["queued", "sent", "failed", "skipped"] }).notNull().default("queued"),
  sentAt: timestamp({ withTimezone: true }),
  error: text(),
  createdAt: createdAt(),
});

/**
 * What a person has chosen to hear about on their phone. The inbox always keeps
 * everything; muting only stops the push. Absence alerts and urgent notices can't be muted.
 */
export const NOTIFICATION_CATEGORIES = ["attendance", "diary", "results", "notices", "requests", "calendar", "fees"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  muted: text({ enum: NOTIFICATION_CATEGORIES }).array().notNull().default(emptyTextArray),
  updatedAt: updatedAt(),
});
