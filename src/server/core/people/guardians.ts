import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { platformStaff, users, refreshTokens } from "@/server/core/identity/schema";
import { maskMobile, normalizeMobile } from "@/server/core/identity/crypto";
import { sendOtp, verifyOtp } from "@/server/core/identity/otp";
import { otherSchoolCount } from "@/server/core/identity/memberships";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { guardianLinks, staff, students } from "./schema";

export type Relation = "father" | "mother" | "guardian";
export type GuardianInput = { relation: Relation; name: string; mobile: string; occupation?: string | null; isPrimary?: boolean };
export type PeopleActor = { schoolId: string; userId: string; name: string; ip?: string | null };

export const RELATION_LABEL: Record<Relation, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };

export function fullName(s: { firstName: string; lastName: string | null }) {
  return [s.firstName, s.lastName].filter(Boolean).join(" ");
}

/** "7-B" for each student's enrollment in the current session. */
export async function currentClassLabels(tx: Tx, schoolId: string, studentIds: string[]) {
  if (!studentIds.length) return new Map<string, { label: string; sectionId: string; rollNumber: number | null }>();
  const rows = await tx
    .select({ studentId: enrollments.studentId, sectionId: sections.id, label: sql<string>`${classes.shortName} || '-' || ${sections.name}`, rollNumber: enrollments.rollNumber })
    .from(enrollments)
    .innerJoin(academicSessions, and(eq(academicSessions.id, enrollments.sessionId), eq(academicSessions.status, "current")))
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.status, "active"), inArray(enrollments.studentId, studentIds)));
  return new Map(rows.map((r) => [r.studentId, { label: r.label, sectionId: r.sectionId, rollNumber: r.rollNumber }]));
}

/**
 * Who already uses this mobile number? Used for the "Link as sibling of …?"
 * prompt. Only this school's children are revealed — never another school's.
 */
export async function lookupGuardian(tx: Tx, schoolId: string, rawMobile: string) {
  const mobile = normalizeMobile(rawMobile);
  if (!mobile) return null;
  const [user] = await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.mobile, mobile));
  if (!user) return { mobile, exists: false as const, userId: null, name: null, children: [] };
  const kids = await tx
    .select({ studentId: students.id, firstName: students.firstName, lastName: students.lastName, relation: guardianLinks.relation, addressLine: students.addressLine, city: students.city, state: students.state, pincode: students.pincode })
    .from(guardianLinks)
    .innerJoin(students, eq(students.id, guardianLinks.studentId))
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.userId, user.id), eq(guardianLinks.active, true), isNull(students.deletedAt)));
  const labels = await currentClassLabels(tx, schoolId, kids.map((k) => k.studentId));
  return {
    mobile,
    exists: true as const,
    userId: user.id,
    // The name is only shown when this person is already a parent here.
    name: kids.length ? user.name : null,
    children: kids.map((k) => ({ studentId: k.studentId, name: fullName(k), relation: k.relation, classLabel: labels.get(k.studentId)?.label ?? null, address: { addressLine: k.addressLine, city: k.city, state: k.state, pincode: k.pincode } })),
  };
}

export type GuardianLookup = NonNullable<Awaited<ReturnType<typeof lookupGuardian>>>;

/** The parent account for a mobile number: the existing one (one login for every child), or a new one. */
export async function upsertGuardianUser(tx: Tx, input: { name: string; mobile: string }) {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw Errors.validation(`${input.mobile} is not a valid 10-digit mobile number.`);
  const [existing] = await tx.select().from(users).where(eq(users.mobile, mobile));
  if (existing) return { user: existing, created: false };
  const [user] = await tx.insert(users).values({ mobile, name: input.name.trim() || "Parent" }).returning();
  return { user, created: true };
}

/** Add (or re-activate) a guardian for a student. */
export async function linkGuardian(tx: Tx, actor: PeopleActor, studentId: string, input: GuardianInput, opts: { silent?: boolean } = {}) {
  if (input.name.trim().length < 2) throw Errors.validation("Enter the guardian's name.");
  const { user, created } = await upsertGuardianUser(tx, input);
  const [student] = await tx.select().from(students).where(and(eq(students.schoolId, actor.schoolId), eq(students.id, studentId)));
  if (!student) throw Errors.notFound("Student");
  const others = await tx.select().from(guardianLinks).where(and(eq(guardianLinks.studentId, studentId), eq(guardianLinks.active, true), ne(guardianLinks.userId, user.id)));
  const primary = input.isPrimary ?? others.every((o) => !o.isPrimary);
  if (primary) await tx.update(guardianLinks).set({ isPrimary: false }).where(eq(guardianLinks.studentId, studentId));
  const values = { relation: input.relation, guardianName: input.name.trim(), occupation: input.occupation?.trim() || null, isPrimary: primary, active: true, accessUntil: null, closedAt: null };
  await tx
    .insert(guardianLinks)
    .values({ schoolId: actor.schoolId, studentId, userId: user.id, ...values })
    .onConflictDoUpdate({ target: [guardianLinks.studentId, guardianLinks.userId], set: values });
  if (!opts.silent)
    await audit(tx, {
      schoolId: actor.schoolId,
      actorId: actor.userId,
      actorName: actor.name,
      surface: "admin",
      action: "guardian.linked",
      entity: "student",
      entityId: studentId,
      summary: `Added ${RELATION_LABEL[input.relation].toLowerCase()} ${input.name.trim()} (${maskMobile(user.mobile!)}) for ${fullName(student)}`,
      ip: actor.ip,
    });
  return { userId: user.id, createdAccount: created };
}

export async function listGuardians(tx: Tx, schoolId: string, studentId: string) {
  return tx
    .select({
      linkId: guardianLinks.id,
      userId: users.id,
      name: sql<string>`coalesce(${guardianLinks.guardianName}, ${users.name})`,
      mobile: users.mobile,
      email: users.email,
      relation: guardianLinks.relation,
      occupation: guardianLinks.occupation,
      isPrimary: guardianLinks.isPrimary,
      active: guardianLinks.active,
      accessUntil: guardianLinks.accessUntil,
      lastSeenAt: users.lastLoginAt,
    })
    .from(guardianLinks)
    .innerJoin(users, eq(users.id, guardianLinks.userId))
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.studentId, studentId), isNull(guardianLinks.closedAt)))
    .orderBy(sql`${guardianLinks.isPrimary} desc`, asc(guardianLinks.relation));
}

async function loadLink(tx: Tx, schoolId: string, linkId: string) {
  const [link] = await tx
    .select({ link: guardianLinks, student: students, userName: users.name })
    .from(guardianLinks)
    .innerJoin(students, eq(students.id, guardianLinks.studentId))
    .innerJoin(users, eq(users.id, guardianLinks.userId))
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.id, linkId)));
  if (!link) throw Errors.notFound("Guardian");
  return link;
}

/** Remove a guardian: their access to this child ends now. */
export async function removeGuardian(tx: Tx, actor: PeopleActor, linkId: string) {
  const { link, student, userName } = await loadLink(tx, actor.schoolId, linkId);
  await tx.update(guardianLinks).set({ active: false, isPrimary: false, accessUntil: null, closedAt: new Date() }).where(eq(guardianLinks.id, linkId));
  if (link.isPrimary) {
    const [next] = await tx.select().from(guardianLinks).where(and(eq(guardianLinks.studentId, student.id), eq(guardianLinks.active, true))).limit(1);
    if (next) await tx.update(guardianLinks).set({ isPrimary: true }).where(eq(guardianLinks.id, next.id));
  }
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: "admin",
    action: "guardian.removed",
    entity: "student",
    entityId: student.id,
    summary: `Removed ${link.guardianName ?? userName} as ${RELATION_LABEL[link.relation].toLowerCase()} of ${fullName(student)}`,
    ip: actor.ip,
  });
}

export async function setPrimaryGuardian(tx: Tx, actor: PeopleActor, linkId: string) {
  const { link, student } = await loadLink(tx, actor.schoolId, linkId);
  if (!link.active) throw Errors.conflict("INACTIVE", "This guardian no longer has access.");
  await tx.update(guardianLinks).set({ isPrimary: false }).where(eq(guardianLinks.studentId, student.id));
  await tx.update(guardianLinks).set({ isPrimary: true }).where(eq(guardianLinks.id, linkId));
}

/**
 * A login number is shared by every school a person belongs to. A school may
 * change it for someone who only uses VPS here; anyone else changes it
 * themselves, from their own app.
 */
async function assertMayChangeMobile(tx: Tx, actor: PeopleActor, userId: string) {
  if (actor.userId === userId) return;
  // Only someone who is a parent or staff member here — never a VPS team member.
  const [parent] = await tx.select({ id: guardianLinks.id }).from(guardianLinks).where(and(eq(guardianLinks.schoolId, actor.schoolId), eq(guardianLinks.userId, userId), isNull(guardianLinks.closedAt))).limit(1);
  const [member] = parent ? [] : await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.schoolId, actor.schoolId), eq(staff.userId, userId), isNull(staff.deletedAt)));
  if (!parent && !member) throw Errors.notFound("Person");
  const [team] = await tx.select({ id: platformStaff.userId }).from(platformStaff).where(eq(platformStaff.userId, userId));
  if (team || (await otherSchoolCount(userId, actor.schoolId)) > 0)
    throw Errors.conflict("SHARED_ACCOUNT", "This person also uses VPS with another school, so only they can change their number — from Profile in their app.");
}

/** Step 1 of a mobile change: send an OTP to the new number. */
export async function requestMobileChange(tx: Tx, actor: PeopleActor, userId: string, rawMobile: string) {
  await assertMayChangeMobile(tx, actor, userId);
  const ip = actor.ip;
  const mobile = normalizeMobile(rawMobile);
  if (!mobile) throw Errors.validation("Enter a valid 10-digit mobile number.");
  const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.mobile, mobile));
  if (taken && taken.id !== userId) throw Errors.conflict("MOBILE_TAKEN", "This number already belongs to another VPS account. Link that account instead.");
  if (taken) throw Errors.validation("That is already the current number.");
  const sent = await sendOtp(mobile, "change_mobile", ip);
  return { ...sent, maskedMobile: maskMobile(mobile) };
}

/**
 * Step 2: verify the OTP sent to the new number, switch the login number and
 * sign the person out everywhere (the old number may be in someone else's hands).
 */
export async function changeUserMobile(tx: Tx, actor: PeopleActor & { surface: "admin" | "teacher" | "family" }, userId: string, rawMobile: string, code: string) {
  const mobile = normalizeMobile(rawMobile);
  if (!mobile) throw Errors.validation("Enter a valid 10-digit mobile number.");
  await assertMayChangeMobile(tx, actor, userId);
  await verifyOtp(mobile, "change_mobile", code);
  const [before] = await tx.select().from(users).where(eq(users.id, userId));
  if (!before) throw Errors.notFound("Person");
  const [taken] = await tx.select({ id: users.id }).from(users).where(and(eq(users.mobile, mobile), ne(users.id, userId)));
  if (taken) throw Errors.conflict("MOBILE_TAKEN", "This number already belongs to another VPS account.");
  await tx.update(users).set({ mobile, mobileVerifiedAt: new Date() }).where(eq(users.id, userId));
  const revoked = await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt))).returning({ id: refreshTokens.id });
  await audit(tx, {
    schoolId: actor.schoolId,
    actorId: actor.userId,
    actorName: actor.name,
    surface: actor.surface,
    action: "user.mobile_changed",
    entity: "user",
    entityId: userId,
    summary: `Changed the mobile number of ${before.name} from ${before.mobile ? maskMobile(before.mobile) : "none"} to ${maskMobile(mobile)} · signed out of ${revoked.length} device${revoked.length === 1 ? "" : "s"}`,
    ip: actor.ip,
  });
  return { signedOut: revoked.length };
}
