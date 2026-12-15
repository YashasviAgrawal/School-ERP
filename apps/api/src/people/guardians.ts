import { type GuardianInput, type GuardianLookup, normalizePhone, sectionLabel } from "@erp/contracts";
import { Errors } from "../common/errors";
import { type SchoolCtx, auditBy } from "../common/school-ctx";
import type { Tx } from "../db/db.module";
import { currentSession } from "../academics/academics.service";

/**
 * Parents and guardians are ordinary accounts found by mobile number: the
 * same number for a second child links the same person, so they sign in once
 * and see every child. Their access to the school (a Parent membership)
 * follows their children: open while one of them studies here.
 */

/** "6 A" for each student's section in the current year. */
export async function currentClassLabels(tx: Tx, schoolId: string, studentIds: string[]) {
  if (!studentIds.length) return new Map<string, string>();
  const year = await currentSession(tx, schoolId);
  const rows = await tx.enrolment.findMany({
    where: { schoolId, sessionId: year.id, studentId: { in: studentIds } },
    select: { studentId: true, section: { select: { name: true, class: { select: { name: true } } } } },
  });
  return new Map(rows.map((r) => [r.studentId, sectionLabel(r.section.class.name, r.section.name)]));
}

/**
 * Who already uses this number. A person's name and children are shown only
 * when they are already a parent in this school, never what they are
 * elsewhere.
 */
export async function lookupGuardian(tx: Tx, schoolId: string, rawPhone: string): Promise<GuardianLookup> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw Errors.validation("Enter a 10-digit mobile number.");
  const user = await tx.user.findUnique({ where: { phone }, select: { id: true, name: true } });
  if (!user) return { phone, exists: false, name: null, children: [] };
  const links = await tx.studentGuardian.findMany({
    where: { schoolId, userId: user.id },
    include: { student: { select: { id: true, name: true, address: true, status: true } } },
    orderBy: { createdAt: "asc" },
  });
  const labels = await currentClassLabels(
    tx,
    schoolId,
    links.map((l) => l.studentId),
  );
  return {
    phone,
    exists: true,
    name: links.length ? user.name : null,
    children: links.map((l) => ({
      studentId: l.student.id,
      name: l.student.name,
      classLabel: labels.get(l.studentId) ?? null,
      relation: l.relation,
      address: l.student.address,
    })),
  };
}

/** The school's Parent role (every school has one; it can't be removed). */
async function parentRoleId(tx: Tx, schoolId: string) {
  const role = await tx.role.findFirst({ where: { schoolId, key: "parent" }, select: { id: true } });
  if (!role) throw Errors.validation("This school has no Parent role. Ask support to restore the default roles.");
  return role.id;
}

/**
 * Open or close a person's family access to the school: open while at least
 * one of their children here is studying; closed (and signed out) otherwise.
 */
export async function syncParentAccess(tx: Tx, schoolId: string, userId: string) {
  const roleId = await parentRoleId(tx, schoolId);
  const studying = await tx.studentGuardian.count({ where: { schoolId, userId, student: { status: "active" } } });
  const m = await tx.membership.findFirst({ where: { schoolId, userId, roleId } });
  if (studying > 0) {
    if (!m) await tx.membership.create({ data: { schoolId, userId, roleId } });
    else if (m.status !== "active") await tx.membership.update({ where: { id: m.id }, data: { status: "active" } });
    return;
  }
  if (m && m.status === "active") {
    await tx.membership.update({ where: { id: m.id }, data: { status: "suspended" } });
    await tx.refreshToken.updateMany({
      where: { schoolId, membershipId: m.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "no_children_studying" },
    });
  }
}

/**
 * Add a parent or guardian to a student: the account for that number (made
 * if new; an existing person keeps their own name), the link, and their
 * access. The first guardian is primary; a new primary replaces the old one.
 */
export async function linkGuardian(
  tx: Tx,
  c: SchoolCtx,
  student: { id: string; name: string },
  input: { name: string; phone: string; relation: GuardianInput["relation"]; primary?: boolean },
  opts: { audit?: boolean } = { audit: true },
) {
  const schoolId = c.who.schoolId;
  const existing = await tx.user.findUnique({ where: { phone: input.phone } });
  if (existing && !existing.active) throw Errors.conflict("PERSON_INACTIVE", `The account for ${input.phone} is switched off. Ask support to switch it on.`);
  const user = existing ?? (await tx.user.create({ data: { name: input.name, phone: input.phone } }));
  const dup = await tx.studentGuardian.findFirst({ where: { schoolId, studentId: student.id, userId: user.id } });
  if (dup) throw Errors.conflict("GUARDIAN_EXISTS", `${user.name} is already a guardian of ${student.name}.`);
  const count = await tx.studentGuardian.count({ where: { schoolId, studentId: student.id } });
  if (count >= 4) throw Errors.validation(`${student.name} already has four guardians. Remove one first.`);
  const hasPrimary = await tx.studentGuardian.count({ where: { schoolId, studentId: student.id, primary: true } });
  const primary = input.primary ?? !hasPrimary;
  if (primary && hasPrimary) await tx.studentGuardian.updateMany({ where: { schoolId, studentId: student.id, primary: true }, data: { primary: false } });
  const link = await tx.studentGuardian.create({ data: { schoolId, studentId: student.id, userId: user.id, relation: input.relation, primary } });
  await syncParentAccess(tx, schoolId, user.id);
  if (opts.audit !== false) {
    await auditBy(tx, c, {
      action: "guardian.add",
      entity: "student",
      entityId: student.id,
      subject: student.name,
      after: { guardian: user.name, relation: input.relation, primary, existingPerson: Boolean(existing) },
    });
  }
  return { link, user, existingPerson: Boolean(existing) };
}

/** The next admission number for the year, e.g. 2026/0042 (skipping any already used). */
export async function nextAdmissionNo(tx: Tx, schoolId: string, yearStart: string) {
  const key = `admission:${yearStart}`;
  for (;;) {
    const series = await tx.numberSeries.upsert({
      where: { schoolId_key: { schoolId, key } },
      create: { schoolId, key, next: 2 },
      update: { next: { increment: 1 } },
    });
    const n = series.next - 1;
    const candidate = `${yearStart}/${String(n).padStart(4, "0")}`;
    if (!(await tx.student.findFirst({ where: { schoolId, admissionNo: candidate }, select: { id: true } }))) return candidate;
  }
}
