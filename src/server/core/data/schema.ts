import { bigint, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { schools } from "@/server/core/platform/schema";

/**
 * A full copy of one school's data, made on request (doc, Security: "a full export of one
 * school on request"; DPDP: "export or deletion of a school's data on request"). The worker
 * builds a ZIP of CSVs and the school's files; it can be downloaded for 7 days, and every
 * request and download is in the school's audit log.
 */
export const dataExports = pgTable(
  "data_exports",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    requestedBy: uuid(),
    requestedByName: text().notNull(),
    /** who asked: the school itself (admin panel) or VPS on its behalf (platform console) */
    surface: text({ enum: ["admin", "platform"] }).notNull(),
    reason: text(),
    status: text({ enum: ["pending", "running", "ready", "failed", "expired"] }).notNull().default("pending"),
    storageKey: text(),
    sizeBytes: bigint({ mode: "number" }),
    /** rows per table, and files copied */
    counts: jsonb().$type<{ tables: Record<string, number>; files: number; missingFiles: number }>(),
    error: text(),
    startedAt: timestamp({ withTimezone: true }),
    readyAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }),
    downloads: integer().notNull().default(0),
    lastDownloadedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.schoolId, t.createdAt), index().on(t.status)],
);
