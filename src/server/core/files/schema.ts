import { integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";

/** Uploaded files live under storage/{school_id}/… and are served by signed links. */
export const files = pgTable("files", {
  id: id(),
  schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
  storageKey: text().notNull().unique(),
  name: text().notNull(),
  mimeType: text().notNull(),
  sizeBytes: integer().notNull(),
  uploadedBy: uuid(),
  createdAt: createdAt(),
});
