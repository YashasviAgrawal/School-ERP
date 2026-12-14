import { date, index, pgTable, text, timestamp, unique, uuid, integer } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { academicSessions, sections, subjects } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { files } from "@/server/core/files/schema";
import { schools } from "@/server/core/platform/schema";

export const DIARY_TYPES = ["homework", "classwork", "note"] as const;
export type DiaryType = (typeof DIARY_TYPES)[number];

/**
 * The class diary: what a subject teacher set or covered in a section on a day.
 * `subjectId` is null for a class teacher's general note to the whole class.
 * Deleting keeps the row (`deletedAt`) so the audit trail still makes sense.
 */
export const diaryEntries = pgTable(
  "diary_entries",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    sectionId: uuid().notNull(),
    subjectId: uuid(),
    date: date().notNull(),
    type: text({ enum: DIARY_TYPES }).notNull(),
    body: text().notNull(),
    dueDate: date(),
    postedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    editedAt: timestamp({ withTimezone: true }),
    deletedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("diary_entries_school_id_uq").on(t.schoolId, t.id),
    index("diary_entries_section_date_idx").on(t.sectionId, t.date),
    index("diary_entries_school_date_idx").on(t.schoolId, t.date),
    index("diary_entries_poster_idx").on(t.schoolId, t.postedBy, t.date),
    tenantFk("fk_diary_entries_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_diary_entries_section", t.schoolId, t.sectionId, sections.schoolId, sections.id),
    tenantFk("fk_diary_entries_subject", t.schoolId, t.subjectId, subjects.schoolId, subjects.id),
  ],
);

/** Photos of the board or worksheet, or a PDF, attached to an entry. */
export const diaryAttachments = pgTable(
  "diary_attachments",
  {
    id: id(),
    schoolId: uuid().notNull(),
    entryId: uuid().notNull(),
    fileId: uuid()
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
  },
  (t) => [
    unique("diary_attachments_file_uq").on(t.entryId, t.fileId),
    tenantFk("fk_diary_attachments_entry", t.schoolId, t.entryId, diaryEntries.schoolId, diaryEntries.id),
  ],
);

/** A parent's optional "Seen" on an entry, per child (so either parent can acknowledge). */
export const diarySeen = pgTable(
  "diary_seen",
  {
    id: id(),
    schoolId: uuid().notNull(),
    entryId: uuid().notNull(),
    studentId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    seenAt: createdAt(),
  },
  (t) => [
    unique("diary_seen_uq").on(t.entryId, t.studentId),
    tenantFk("fk_diary_seen_entry", t.schoolId, t.entryId, diaryEntries.schoolId, diaryEntries.id),
    tenantFk("fk_diary_seen_student", t.schoolId, t.studentId, students.schoolId, students.id),
  ],
);

/** The day's digest went out for this school and date (so the job never sends it twice). */
export const diaryDigests = pgTable(
  "diary_digests",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    date: date().notNull(),
    families: integer().notNull().default(0),
    sentAt: createdAt(),
  },
  (t) => [unique("diary_digests_day_uq").on(t.schoolId, t.date)],
);
