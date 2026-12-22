import { type FamilyYear, sectionLabel } from "@erp/contracts";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID } from "../common/school-ctx";
import type { Tx } from "../db/db.module";
import { currentSession } from "../academics/academics.service";
import { familyVisible, leaverRule, leftWindow } from "../people/leavers";

/**
 * The child an app screen is about: a student is always themselves; a parent
 * names one of their own children (their first, studying ones first, when
 * they don't). Anyone else, or another family's child, gets "not found"
 * (Lock 1).
 *
 * A child who has left is still theirs within the school's window, but only
 * for the screens of past records, which pass `leavers`; any other screen
 * answers that the child has left.
 */
export async function myStudent(tx: Tx, c: SchoolCtx, sessionId: string, studentId?: string | null, opts: { leavers?: boolean } = {}) {
  const schoolId = c.who.schoolId;
  let id: string | null;
  let left: { on: string; until: string } | null = null;
  if (c.who.audience === "student") {
    const login = await tx.studentLogin.findFirst({ where: { schoolId, userId: c.who.userId }, select: { admissionNo: true } });
    const s = login ? await tx.student.findFirst({ where: { schoolId, admissionNo: login.admissionNo }, select: { id: true } }) : null;
    id = s?.id ?? null;
    if (studentId && studentId !== id) throw Errors.notFound("Student");
  } else if (c.who.audience === "parent") {
    if (studentId && !UUID.test(studentId)) throw Errors.notFound("Student");
    const rule = await leaverRule(tx, schoolId);
    const link = await tx.studentGuardian.findFirst({
      where: { schoolId, userId: c.who.userId, student: familyVisible(rule), ...(studentId ? { studentId } : {}) },
      // studying children first (the status order is active, left, tc_issued)
      orderBy: [{ student: { status: "asc" } }, { student: { name: "asc" } }],
      select: { studentId: true, student: { select: { name: true, status: true, leftOn: true, erasedAt: true } } },
    });
    id = link?.studentId ?? null;
    if (link && link.student.status !== "active") {
      left = leftWindow(link.student, rule);
      if (!opts.leavers) throw Errors.conflict("STUDENT_LEFT", `${link.student.name} has left the school. The app shows their past records only.`);
    }
  } else {
    throw Errors.forbidden("see a child's day here");
  }
  if (!id) throw Errors.notFound("Student");
  const student = await tx.student.findFirstOrThrow({ where: { id, schoolId }, select: { id: true, name: true } });
  const e = await tx.enrolment.findFirst({
    // a leaver's class that year is the one they left from
    where: { schoolId, studentId: id, sessionId, ...(left ? {} : { status: { not: "left" } }) },
    select: { sectionId: true, section: { select: { name: true, classId: true, class: { select: { name: true } } } } },
  });
  return {
    id: student.id,
    name: student.name,
    section: e ? { id: e.sectionId, classId: e.section.classId, label: sectionLabel(e.section.class.name, e.section.name) } : null,
    left,
  };
}

/**
 * The child and year a screen of past records shows (attendance, results,
 * fees): this year unless the family picked another year the child was in a
 * class here, or, for a child who left with no class this year, their last
 * year.
 */
export async function familyYear(tx: Tx, c: SchoolCtx, studentId?: string | null, yearId?: string | null) {
  const schoolId = c.who.schoolId;
  const current = await currentSession(tx, schoolId);
  const now = await myStudent(tx, c, current.id, studentId, { leavers: true });
  const pastYears = { status: { in: ["current" as const, "closed" as const] } };
  let session = current;
  if (yearId) {
    if (!UUID.test(yearId)) throw Errors.notFound("Year");
    const e = await tx.enrolment.findFirst({ where: { schoolId, studentId: now.id, sessionId: yearId, session: pastYears }, select: { session: true } });
    if (!e) throw Errors.notFound("Year");
    session = e.session;
  } else if (!now.section && now.left) {
    const e = await tx.enrolment.findFirst({
      where: { schoolId, studentId: now.id, session: pastYears },
      orderBy: { session: { startsOn: "desc" } },
      select: { session: true },
    });
    if (e) session = e.session;
  }
  const child = session.id === current.id ? now : await myStudent(tx, c, session.id, now.id, { leavers: true });
  const year: FamilyYear = { id: session.id, name: session.name, current: session.id === current.id };
  return { session, child, year };
}
