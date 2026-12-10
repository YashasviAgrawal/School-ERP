import { boolean, date, index, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { tenantFk } from "@/server/db/tenant-fk";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { files } from "@/server/core/files/schema";

/** Profiles are not session-wise; their class/section (enrollments) are. */
export const students = pgTable(
  "students",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    admissionNo: text().notNull(),
    firstName: text().notNull(),
    lastName: text(),
    gender: text({ enum: ["male", "female", "other"] }),
    dateOfBirth: date(),
    photoUrl: text(),
    bloodGroup: text(),
    addressLine: text(),
    city: text(),
    state: text(),
    pincode: text(),
    admissionDate: date(),
    status: text({ enum: ["active", "left", "alumni"] }).notNull().default("active"),
    leftAt: date(),
    leftReason: text(),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("students_school_id_uq").on(t.schoolId, t.id),
    unique("students_admission_no_uq").on(t.schoolId, t.admissionNo),
    index("students_name_idx").on(t.schoolId, t.firstName),
  ],
);

/** Staff = a user's membership of a school (admin, teacher, office staff). */
export const staff = pgTable(
  "staff",
  {
    id: id(),
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    employeeNo: text().notNull(),
    designation: text().notNull().default("Teacher"),
    department: text(),
    qualifications: text(),
    joiningDate: date(),
    gender: text({ enum: ["male", "female", "other"] }),
    photoUrl: text(),
    status: text({ enum: ["active", "inactive"] }).notNull().default("active"),
    deletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("staff_school_id_uq").on(t.schoolId, t.id),
    unique("staff_user_uq").on(t.schoolId, t.userId),
    unique("staff_employee_no_uq").on(t.schoolId, t.employeeNo),
  ],
);

/** Links a user (parent/guardian) to a student. Each student belongs to exactly one school. */
export const guardianLinks = pgTable(
  "guardian_links",
  {
    id: id(),
    schoolId: uuid().notNull(),
    studentId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    relation: text({ enum: ["father", "mother", "guardian"] }).notNull(),
    guardianName: text(),
    occupation: text(),
    isPrimary: boolean().notNull().default(false),
    active: boolean().notNull().default(true),
    /** When a student leaves, parents keep read-only access until this date. */
    accessUntil: date(),
    closedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("guardian_links_uq").on(t.studentId, t.userId),
    index("guardian_links_user_idx").on(t.userId),
    tenantFk("fk_gl_student", t.schoolId, t.studentId, students.schoolId, students.id),
  ],
);

export const studentDocuments = pgTable(
  "student_documents",
  {
    id: id(),
    schoolId: uuid().notNull(),
    studentId: uuid().notNull(),
    fileId: uuid()
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    title: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [tenantFk("fk_sd_student", t.schoolId, t.studentId, students.schoolId, students.id)],
);

/**
 * Optional student login (doc "Login methods": "Admission number + password set by the parent";
 * "Sees only their own record, no switcher"). The student gets an account of their own (`userId`,
 * no mobile) so sessions, devices and the audit log work as for anyone else. A parent sets the
 * password; turning it off keeps the row (who set it, when) with no password.
 */
export const studentLogins = pgTable(
  "student_logins",
  {
    studentId: uuid().primaryKey(),
    schoolId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    /** null = turned off */
    passwordHash: text(),
    setBy: uuid().references(() => users.id, { onDelete: "set null" }),
    setByName: text(),
    setAt: timestamp({ withTimezone: true }),
    turnedOffAt: timestamp({ withTimezone: true }),
    turnedOffBy: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantFk("fk_sl_student", t.schoolId, t.studentId, students.schoolId, students.id)],
);
