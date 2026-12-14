import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";

/** Who did what, before/after, and why. school_id NULL = platform-level entry. */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    schoolId: uuid().references(() => schools.id, { onDelete: "cascade" }),
    actorId: uuid(),
    actorName: text(),
    surface: text(),
    action: text().notNull(),
    entity: text(),
    entityId: text(),
    summary: text(),
    before: jsonb(),
    after: jsonb(),
    reason: text(),
    ip: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.schoolId, t.createdAt), index().on(t.entity, t.entityId)],
);
