import { HttpStatus } from "@nestjs/common";
import type { StudentAppSignIn } from "@erp/contracts";
import { hashPassword } from "@erp/db";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, auditBy } from "../common/school-ctx";
import type { Tx } from "../db/db.module";
import { temporaryPassword } from "../console/temp-password";

/**
 * A student's own sign-in to the app: the school's code, their admission
 * number and a password. The office gives it, sets a new password when it is
 * forgotten, and switches it off; it goes off by itself when the student
 * leaves (left, transfer certificate, or leaving at year end) and stays off
 * if they are re-admitted, until the office gives it again.
 *
 * A sign-in is a person (users) with the school's Student role and a
 * student_logins row naming the admission number. Those people belong to
 * this one student: they have no email or phone and no other role.
 */

export type SignInState = "none" | "on" | "off";

async function studentRoleId(tx: Tx, schoolId: string) {
  const role = await tx.role.findFirst({ where: { schoolId, key: "student" }, select: { id: true } });
  if (!role) throw Errors.validation("This school has no Student role. Ask support to restore the default roles.");
  return role.id;
}

export async function signInState(tx: Tx, schoolId: string, admissionNo: string): Promise<SignInState> {
  const login = await tx.studentLogin.findUnique({ where: { schoolId_admissionNo: { schoolId, admissionNo } }, select: { userId: true } });
  if (!login) return "none";
  const on = await tx.membership.count({ where: { schoolId, userId: login.userId, status: "active", role: { audience: "student" } } });
  return on > 0 ? "on" : "off";
}

/** Give a sign-in, or a new password for it (switching it back on). Signs the old password's devices out. */
export async function giveSignIn(tx: Tx, c: SchoolCtx, s: { id: string; name: string; admissionNo: string; status: string }): Promise<StudentAppSignIn> {
  const schoolId = c.who.schoolId;
  if (s.status !== "active") throw Errors.validation(`${s.name} has left. Re-admit them first.`);
  const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { code: true } });
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const roleId = await studentRoleId(tx, schoolId);

  const login = await tx.studentLogin.findUnique({ where: { schoolId_admissionNo: { schoolId, admissionNo: s.admissionNo } }, select: { userId: true } });
  let action: "student.sign_in_given" | "student.sign_in_password";
  if (login) {
    const other = await tx.membership.count({ where: { schoolId, userId: login.userId, role: { audience: { not: "student" } } } });
    if (other > 0)
      throw new AppError("NOT_A_STUDENT_SIGN_IN", "This sign-in belongs to someone with another role here. Ask support to look at it.", HttpStatus.CONFLICT);
    await tx.user.update({ where: { id: login.userId }, data: { passwordHash, active: true } });
    await tx.refreshToken.updateMany({
      where: { schoolId, userId: login.userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: "password_set_by_school" },
    });
    const m = await tx.membership.findFirst({ where: { schoolId, userId: login.userId, roleId } });
    if (!m) await tx.membership.create({ data: { schoolId, userId: login.userId, roleId } });
    else if (m.status !== "active") await tx.membership.update({ where: { id: m.id }, data: { status: "active" } });
    action = "student.sign_in_password";
  } else {
    const u = await tx.user.create({ data: { name: s.name, passwordHash } });
    await tx.membership.create({ data: { schoolId, userId: u.id, roleId } });
    await tx.studentLogin.create({ data: { schoolId, userId: u.id, admissionNo: s.admissionNo } });
    action = "student.sign_in_given";
  }
  await auditBy(tx, c, { action, entity: "student", entityId: s.id, subject: s.name, after: { admissionNo: s.admissionNo } });
  return { schoolCode: school.code, admissionNo: s.admissionNo, password };
}

/** Switch a student's sign-in off and end its sessions; returns false when there was none on. */
export async function switchOffSignIn(tx: Tx, schoolId: string, admissionNo: string, reason: string): Promise<boolean> {
  const login = await tx.studentLogin.findUnique({ where: { schoolId_admissionNo: { schoolId, admissionNo } }, select: { userId: true } });
  if (!login) return false;
  const r = await tx.membership.updateMany({
    where: { schoolId, userId: login.userId, status: "active", role: { audience: "student" } },
    data: { status: "suspended" },
  });
  await tx.refreshToken.updateMany({ where: { schoolId, userId: login.userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  return r.count > 0;
}
