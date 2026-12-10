import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { withUser } from "@/server/db/tenant";
import { AppError } from "@/server/core/http/errors";
import { audit } from "@/server/core/audit";
import { getSettings, type SchoolSettings } from "@/server/core/settings";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { classes, enrollments, sections } from "@/server/core/academics/schema";
import { studentLogins, students } from "@/server/core/people/schema";
import { schools } from "@/server/core/platform/schema";
import { users } from "./schema";
import { hashPassword } from "./crypto";
import { revokeAllForUser } from "./tokens";

/**
 * Optional student login (doc "Login methods"): "Student (optional, senior classes) ·
 * Admission number + password set by the parent · Sees only their own record, no switcher".
 * The school turns it on and picks from which classes; a parent sets the password per child.
 */

export type LoginFrom = SchoolSettings["auth.studentLoginFrom"];

const WING_RANK = { pre_primary: 0, primary: 1, middle: 2, secondary: 3, senior_secondary: 4 } as const;
const FROM_RANK: Record<LoginFrom, number> = { all: -1, middle: 2, secondary: 3, senior_secondary: 4 };
export const FROM_LABEL: Record<LoginFrom, string> = { all: "every class", middle: "Class 6 and up", secondary: "Class 9 and up", senior_secondary: "Class 11 and up" };

/** Why a student can't have a login right now. */
export type Unavailable = "off" | "class" | "left";

export type Eligibility = { ok: true; from: LoginFrom } | { ok: false; why: Unavailable; from: LoginFrom };

/**
 * May this student have a login now? The school allows it, the student is still at the school,
 * and this year's class is in the wings the school chose. A class with no wing set only
 * qualifies when the school allows every class.
 */
export async function eligibility(tx: Tx, schoolId: string, studentId: string): Promise<Eligibility> {
  const settings = await getSettings(tx, schoolId);
  const from = settings["auth.studentLoginFrom"];
  if (!settings["auth.studentLogin"]) return { ok: false, why: "off", from };
  const [s] = await tx
    .select({ status: students.status })
    .from(students)
    .where(and(eq(students.schoolId, schoolId), eq(students.id, studentId), isNull(students.deletedAt)));
  if (!s || s.status !== "active") return { ok: false, why: "left", from };
  if (from === "all") return { ok: true, from };
  const session = await getCurrentSession(tx, schoolId);
  if (!session) return { ok: false, why: "class", from };
  const [e] = await tx
    .select({ wing: classes.wing })
    .from(enrollments)
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId), eq(enrollments.sessionId, session.id), eq(enrollments.status, "active")));
  const rank = e?.wing ? WING_RANK[e.wing] : -2;
  return rank >= FROM_RANK[from] ? { ok: true, from } : { ok: false, why: "class", from };
}

export function unavailableError(why: Unavailable, from: LoginFrom, who: { firstName: string; school: string }) {
  if (why === "off") return new AppError("STUDENT_LOGIN_OFF", `${who.school} hasn't turned on student login. Please ask the school office.`, 403);
  if (why === "left") return new AppError("STUDENT_LOGIN_LEFT", `${who.firstName} is no longer studying at ${who.school}.`, 403);
  return new AppError("STUDENT_LOGIN_CLASS", `Student login at ${who.school} is for ${FROM_LABEL[from]}.`, 403);
}

/** Password rules: long enough to resist guessing, easy enough for a child to type. */
export const studentPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(64, "Keep the password under 64 characters.")
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), "Mix letters and numbers.");

export type StudentLoginStatus = {
  /** a password can be set (the school allows it for this child) */
  available: boolean;
  /** why not, when it can't */
  unavailable: Unavailable | null;
  from: LoginFrom;
  /** the child can sign in now */
  on: boolean;
  setByName: string | null;
  /** the parent who set the password (to say "you") */
  setByUserId: string | null;
  setAt: string | null;
  lastSignInAt: string | null;
  /** what the child types on the sign-in screen */
  admissionNo: string;
  schoolCode: string;
};

export async function loginStatus(tx: Tx, schoolId: string, studentId: string): Promise<StudentLoginStatus> {
  const [row] = await tx
    .select({ s: students, l: studentLogins, lastLoginAt: users.lastLoginAt, code: schools.code })
    .from(students)
    .innerJoin(schools, eq(schools.id, students.schoolId))
    .leftJoin(studentLogins, eq(studentLogins.studentId, students.id))
    .leftJoin(users, eq(users.id, studentLogins.userId))
    .where(and(eq(students.schoolId, schoolId), eq(students.id, studentId)));
  if (!row) throw new AppError("NOT_FOUND", "Student not found.", 404);
  const e = await eligibility(tx, schoolId, studentId);
  const set = !!row.l?.passwordHash;
  return {
    available: e.ok,
    unavailable: e.ok ? null : e.why,
    from: e.from,
    on: set && e.ok,
    setByName: set ? (row.l?.setByName ?? null) : null,
    setByUserId: set ? (row.l?.setBy ?? null) : null,
    setAt: set ? (row.l?.setAt?.toISOString() ?? null) : null,
    lastSignInAt: set ? (row.lastLoginAt?.toISOString() ?? null) : null,
    admissionNo: row.s.admissionNo,
    schoolCode: row.code,
  };
}

export type LoginActor = { userId: string; name: string; surface: "family" | "admin"; ip?: string | null };

/**
 * A parent sets (or changes) the child's password. The first time, the child gets an account
 * of their own. Changing it signs the child out on every phone.
 */
export async function setPassword(tx: Tx, actor: LoginActor, schoolId: string, studentId: string, password: string) {
  const [s] = await tx
    .select({ s: students, school: schools.name })
    .from(students)
    .innerJoin(schools, eq(schools.id, students.schoolId))
    .where(and(eq(students.schoolId, schoolId), eq(students.id, studentId)));
  if (!s) throw new AppError("NOT_FOUND", "Student not found.", 404);
  const e = await eligibility(tx, schoolId, studentId);
  if (!e.ok) throw unavailableError(e.why, e.from, { firstName: s.s.firstName, school: s.school });
  const parsed = studentPassword.safeParse(password);
  if (!parsed.success) throw new AppError("VALIDATION_FAILED", parsed.error.issues[0]?.message ?? "Choose another password.", 422);
  if (password.trim().toLowerCase() === s.s.admissionNo.toLowerCase()) throw new AppError("VALIDATION_FAILED", "Don't use the admission number as the password.", 422);

  const name = [s.s.firstName, s.s.lastName].filter(Boolean).join(" ");
  const [before] = await tx.select().from(studentLogins).where(eq(studentLogins.studentId, studentId));
  let userId = before?.userId;
  if (userId) await tx.update(users).set({ name, status: "active" }).where(eq(users.id, userId));
  else [{ id: userId }] = await tx.insert(users).values({ name }).returning({ id: users.id });

  const now = new Date();
  const values = { passwordHash: await hashPassword(password), setBy: actor.userId, setByName: actor.name, setAt: now, turnedOffAt: null, turnedOffBy: null, updatedAt: now };
  if (before) await tx.update(studentLogins).set(values).where(eq(studentLogins.studentId, studentId));
  else await tx.insert(studentLogins).values({ studentId, schoolId, userId, ...values });

  const changed = !!before?.passwordHash;
  if (changed) await revokeAllForUser(userId);
  await audit(tx, {
    schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: actor.surface,
    action: changed ? "student_login.password_changed" : "student_login.turned_on",
    entity: "student",
    entityId: studentId,
    summary: changed ? `Changed ${name}'s student login password` : `Turned on student login for ${name}`,
    ip: actor.ip,
  });
  return loginStatus(tx, schoolId, studentId);
}

/** Stop the child's login (a parent, or the school office): no password, signed out everywhere. */
export async function turnOff(tx: Tx, actor: LoginActor, schoolId: string, studentId: string) {
  const [row] = await tx
    .select({ l: studentLogins, firstName: students.firstName, lastName: students.lastName })
    .from(studentLogins)
    .innerJoin(students, eq(students.id, studentLogins.studentId))
    .where(and(eq(studentLogins.schoolId, schoolId), eq(studentLogins.studentId, studentId)));
  if (row?.l.passwordHash) {
    const name = [row.firstName, row.lastName].filter(Boolean).join(" ");
    await tx
      .update(studentLogins)
      .set({ passwordHash: null, turnedOffAt: new Date(), turnedOffBy: actor.name, updatedAt: new Date() })
      .where(eq(studentLogins.studentId, studentId));
    await revokeAllForUser(row.l.userId);
    await audit(tx, {
      schoolId,
      actorId: actor.userId,
      actorName: actor.name,
      surface: actor.surface,
      action: "student_login.turned_off",
      entity: "student",
      entityId: studentId,
      summary: `Turned off student login for ${name}`,
      ip: actor.ip,
    });
  }
  return loginStatus(tx, schoolId, studentId);
}

/** The student a login belongs to, if this account is a student's own. */
export async function studentOfLogin(userId: string) {
  const [row] = await withUser(userId, (tx) =>
    tx.select({ studentId: studentLogins.studentId, schoolId: studentLogins.schoolId, on: studentLogins.passwordHash }).from(studentLogins).where(eq(studentLogins.userId, userId)),
  );
  return row ? { studentId: row.studentId, schoolId: row.schoolId, on: !!row.on } : null;
}
