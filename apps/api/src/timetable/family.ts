import { sectionLabel } from "@erp/contracts";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID } from "../common/school-ctx";
import type { Tx } from "../db/db.module";

/**
 * The child an app screen is about: a student is always themselves; a parent
 * names one of their own children (their first, when they don't). Anyone
 * else, or another family's child, gets "not found" (Lock 1).
 */
export async function myStudent(tx: Tx, c: SchoolCtx, sessionId: string, studentId?: string | null) {
  const schoolId = c.who.schoolId;
  let id: string | null;
  if (c.who.audience === "student") {
    const login = await tx.studentLogin.findFirst({ where: { schoolId, userId: c.who.userId }, select: { admissionNo: true } });
    const s = login ? await tx.student.findFirst({ where: { schoolId, admissionNo: login.admissionNo }, select: { id: true } }) : null;
    id = s?.id ?? null;
    if (studentId && studentId !== id) throw Errors.notFound("Student");
  } else if (c.who.audience === "parent") {
    if (studentId && !UUID.test(studentId)) throw Errors.notFound("Student");
    const link = await tx.studentGuardian.findFirst({
      where: { schoolId, userId: c.who.userId, student: { status: "active" }, ...(studentId ? { studentId } : {}) },
      orderBy: { student: { name: "asc" } },
      select: { studentId: true },
    });
    id = link?.studentId ?? null;
  } else {
    throw Errors.forbidden("see a child's day here");
  }
  if (!id) throw Errors.notFound("Student");
  const student = await tx.student.findFirstOrThrow({ where: { id, schoolId }, select: { id: true, name: true } });
  const e = await tx.enrolment.findFirst({
    where: { schoolId, studentId: id, sessionId, status: { not: "left" } },
    select: { sectionId: true, section: { select: { name: true, classId: true, class: { select: { name: true } } } } },
  });
  return {
    id: student.id,
    name: student.name,
    section: e ? { id: e.sectionId, classId: e.section.classId, label: sectionLabel(e.section.class.name, e.section.name) } : null,
  };
}
