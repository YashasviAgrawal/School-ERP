import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { academicSessions } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";

export const CALENDAR_TYPES = ["holiday", "event", "ptm", "exam", "test"] as const;
export type CalendarType = (typeof CALENDAR_TYPES)[number];

/**
 * One calendar per school per session (shared core): holidays, events and PTMs the office
 * adds, plus exam papers and class tests that the Tests/Exams modules place here.
 * Holidays set the working days — attendance can't be marked on them and they are left
 * out of attendance %.
 */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    type: text({ enum: CALENDAR_TYPES }).notNull(),
    title: text().notNull(),
    description: text(),
    startDate: date().notNull(),
    /** inclusive; same as startDate for a one-day item */
    endDate: date().notNull(),
    /** optional "HH:MM" for PTMs, papers, events */
    startTime: text(),
    endTime: text(),
    /** NULL = the whole school; otherwise only these sections of the session */
    sectionIds: uuid().array(),
    /** typed by the office, or placed by the Tests / Exams modules (kept in step by their events) */
    source: text({ enum: ["manual", "test", "exam"] }).notNull().default("manual"),
    sourceId: text(),
    createdBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("calendar_events_school_id_uq").on(t.schoolId, t.id),
    index("calendar_events_range_idx").on(t.schoolId, t.sessionId, t.startDate),
    uniqueIndex("calendar_events_source_uq").on(t.schoolId, t.source, t.sourceId).where(sql`source_id IS NOT NULL`),
    check("calendar_events_dates_ck", sql`${t.endDate} >= ${t.startDate}`),
    tenantFk("fk_calendar_events_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
  ],
);
