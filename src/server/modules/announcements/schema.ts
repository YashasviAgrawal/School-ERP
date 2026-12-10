import { sql } from "drizzle-orm";
import { boolean, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { academicSessions } from "@/server/core/academics/schema";
import { users } from "@/server/core/identity/schema";
import { files } from "@/server/core/files/schema";

/**
 * Who a notice goes to (doc "Announcements"): the whole school, staff only, parents only,
 * chosen classes or sections, or chosen students. A teacher picks from their own sections.
 */
export const AUDIENCE_KINDS = ["school", "staff", "parents", "class", "section", "student"] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];

/**
 * A notice from the school. It goes out at `publishedAt` (now, or at `scheduledFor` by
 * the job). Withdrawing keeps the row so read counts and the audit trail still make sense.
 */
export const announcements = pgTable(
  "announcements",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    fileId: uuid().references(() => files.id, { onDelete: "set null" }),
    /** also sent by SMS when the school allows it (Settings) */
    urgent: boolean().notNull().default(false),
    /** shows an "Acknowledge" button to parents */
    needsAck: boolean().notNull().default(false),
    scheduledFor: timestamp({ withTimezone: true }),
    publishedAt: timestamp({ withTimezone: true }),
    /** how many people it reached when it went out */
    recipients: integer().notNull().default(0),
    sentBy: uuid().references(() => users.id, { onDelete: "set null" }),
    /** "Principal", "Class teacher, 7-B" — shown to parents, fixed when it is sent */
    senderLabel: text().notNull(),
    surface: text({ enum: ["admin", "teacher"] }).notNull(),
    createdAt: createdAt(),
    editedAt: timestamp({ withTimezone: true }),
    withdrawnAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("announcements_school_id_uq").on(t.schoolId, t.id),
    index("announcements_school_published_idx").on(t.schoolId, t.publishedAt),
    index("announcements_due_idx").on(t.scheduledFor).where(sql`${t.publishedAt} IS NULL AND ${t.withdrawnAt} IS NULL`),
    tenantFk("fk_announcements_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
  ],
);

/** The audience as chosen: one row per kind, or per class / section / student picked. */
export const announcementAudiences = pgTable(
  "announcement_audiences",
  {
    id: id(),
    schoolId: uuid().notNull(),
    announcementId: uuid().notNull(),
    kind: text({ enum: AUDIENCE_KINDS }).notNull(),
    targetId: uuid(),
  },
  (t) => [
    index("announcement_audiences_announcement_idx").on(t.announcementId),
    tenantFk("fk_announcement_audiences_announcement", t.schoolId, t.announcementId, announcements.schoolId, announcements.id),
  ],
);

/**
 * Everyone a notice reached, fixed when it went out, with when they read and acknowledged
 * it. A parent gets one row listing the children it is about; a teacher who is also a
 * parent gets a staff row and a family row.
 */
export const announcementReads = pgTable(
  "announcement_reads",
  {
    id: id(),
    schoolId: uuid().notNull(),
    announcementId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text({ enum: ["family", "staff"] }).notNull(),
    studentIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
    readAt: timestamp({ withTimezone: true }),
    acknowledgedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    unique("announcement_reads_uq").on(t.announcementId, t.userId, t.role),
    index("announcement_reads_user_idx").on(t.userId, t.role),
    index("announcement_reads_students_idx").using("gin", t.studentIds),
    tenantFk("fk_announcement_reads_announcement", t.schoolId, t.announcementId, announcements.schoolId, announcements.id),
  ],
);
