import { jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { updatedAt } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";

export const schoolSettings = pgTable(
  "school_settings",
  {
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    key: text().notNull(),
    value: jsonb().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.schoolId, t.key] })],
);
