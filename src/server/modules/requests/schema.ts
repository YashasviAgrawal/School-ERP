import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { files } from "@/server/core/files/schema";
import { academicSessions, sections } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";

/** Each kind has its own short form; a school's custom types use the plain "query" form. */
export const REQUEST_KINDS = ["leave", "profile_correction", "certificate", "meeting", "query"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** Doc: leave, meetings and general queries go to the class teacher; certificates and profile corrections to the office. */
export const REQUEST_ROUTES = ["class_teacher", "office"] as const;
export type RequestRoute = (typeof REQUEST_ROUTES)[number];

export const REQUEST_STATUS = ["submitted", "in_review", "approved", "rejected", "resolved", "withdrawn"] as const;
export type RequestStatus = (typeof REQUEST_STATUS)[number];

/** Request types are set per school: names, routing, and which ones parents can pick. */
export const requestTypes = pgTable(
  "request_types",
  {
    id: id(),
    schoolId: uuid()
      .notNull()
      .references(() => schools.id, { onDelete: "cascade" }),
    kind: text({ enum: REQUEST_KINDS }).notNull(),
    name: text().notNull(),
    description: text(),
    route: text({ enum: REQUEST_ROUTES }).notNull(),
    active: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [unique("request_types_school_id_uq").on(t.schoolId, t.id), unique("request_types_name_uq").on(t.schoolId, t.name)],
);

/** Leave: dates and reason. Profile correction: field → proposed value. And so on per kind. */
export type RequestDetails = {
  reason?: string;
  /** profile correction: what the parent wants changed (and what it said before) */
  changes?: { field: string; from: string | null; to: string }[];
  certificate?: string;
  purpose?: string;
  topic?: string;
  preferredTime?: string | null;
  message?: string;
};

/**
 * A parent's request about one child. `route` is fixed when it is raised (a class with no
 * class teacher goes to the office), and `sectionId` is the class the child was in then.
 */
export const requests = pgTable(
  "requests",
  {
    id: id(),
    schoolId: uuid().notNull(),
    sessionId: uuid().notNull(),
    typeId: uuid().notNull(),
    kind: text({ enum: REQUEST_KINDS }).notNull(),
    studentId: uuid().notNull(),
    sectionId: uuid(),
    raisedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    route: text({ enum: REQUEST_ROUTES }).notNull(),
    status: text({ enum: REQUEST_STATUS }).notNull().default("submitted"),
    summary: text().notNull(),
    details: jsonb().$type<RequestDetails>().notNull().default({}),
    /** leave: the days; meeting: the preferred day (fromDate only) */
    fromDate: date(),
    toDate: date(),
    fileId: uuid().references(() => files.id, { onDelete: "set null" }),
    decidedBy: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    decisionNote: text(),
    /** last time either side did something; reminders count from here */
    lastActivityAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    remindedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("requests_school_id_uq").on(t.schoolId, t.id),
    index("requests_school_status_idx").on(t.schoolId, t.status, t.createdAt),
    index("requests_section_status_idx").on(t.sectionId, t.status),
    index("requests_student_idx").on(t.studentId, t.createdAt),
    check("requests_dates_ck", sql`${t.toDate} IS NULL OR ${t.toDate} >= ${t.fromDate}`),
    tenantFk("fk_requests_session", t.schoolId, t.sessionId, academicSessions.schoolId, academicSessions.id),
    tenantFk("fk_requests_type", t.schoolId, t.typeId, requestTypes.schoolId, requestTypes.id, "restrict"),
    tenantFk("fk_requests_student", t.schoolId, t.studentId, students.schoolId, students.id),
    tenantFk("fk_requests_section", t.schoolId, t.sectionId, sections.schoolId, sections.id, "restrict"),
  ],
);

/** The thread under a request: replies from either side, and every status change. */
export const requestComments = pgTable(
  "request_comments",
  {
    id: id(),
    schoolId: uuid().notNull(),
    requestId: uuid().notNull(),
    authorId: uuid().references(() => users.id, { onDelete: "set null" }),
    authorName: text().notNull(),
    side: text({ enum: ["family", "school"] }).notNull(),
    kind: text({ enum: ["comment", "status"] }).notNull().default("comment"),
    status: text({ enum: REQUEST_STATUS }),
    body: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("request_comments_request_idx").on(t.requestId, t.createdAt),
    tenantFk("fk_request_comments_request", t.schoolId, t.requestId, requests.schoolId, requests.id),
  ],
);
