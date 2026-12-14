import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withTenant, withUser } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { staffMemberships } from "@/server/core/identity/scope";
import { guardianLinks } from "@/server/core/people/schema";
import { studentOfLogin } from "@/server/core/identity/student-login";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { loadPermissionSet, type PermissionSet } from "@/server/core/rbac/engine";
import { getSchoolById } from "@/server/core/platform/schools";
import { Errors } from "@/server/core/http/errors";
import type { AccessClaims } from "@/server/core/identity/tokens";

export type TeacherApiCtx = { schoolId: string; userId: string; name: string; timeZone: string; perms: PermissionSet };

/**
 * REST calls from the teacher app: the token names the school; the person must still be
 * active staff there (a valid token outlives a deactivation by up to its lifetime).
 */
export async function withTeacherApi<T>(claims: AccessClaims, fn: (tx: Tx, ctx: TeacherApiCtx) => Promise<T>) {
  if (!claims.sch) throw Errors.forbidden("use the teacher app without a school");
  const school = await getSchoolById(claims.sch);
  if (!school || school.status === "suspended") throw Errors.forbidden("use this school");
  if (!(await staffMemberships(claims.sub)).some((m) => m.schoolId === school.id)) throw Errors.forbidden("use this school");
  return withTenant({ schoolId: school.id, userId: claims.sub }, async (tx) => {
    const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, claims.sub));
    const session = await getCurrentSession(tx, school.id);
    const perms = await loadPermissionSet(tx, school.id, claims.sub, session?.id ?? null);
    return fn(tx, { schoolId: school.id, userId: claims.sub, name: user?.name ?? "Teacher", timeZone: school.timeZone, perms });
  });
}

/**
 * REST calls from the parent app: the student must be in the token and still linked to this
 * parent (or, for a student's own login, still be that student's login and turned on).
 */
export async function withStudentApi<T>(claims: AccessClaims, studentId: string, fn: (tx: Tx, schoolId: string) => Promise<T>) {
  if (!(claims.stu ?? []).includes(studentId)) throw Errors.forbidden("see this student");
  if (claims.knd === "student") {
    const own = await studentOfLogin(claims.sub);
    if (!own?.on || own.studentId !== studentId) throw Errors.forbidden("see this student");
    return withTenant({ schoolId: own.schoolId, userId: claims.sub }, (tx) => fn(tx, own.schoolId));
  }
  const [link] = await withUser(claims.sub, (tx) =>
    tx
      .select({ schoolId: guardianLinks.schoolId })
      .from(guardianLinks)
      .where(and(eq(guardianLinks.userId, claims.sub), eq(guardianLinks.studentId, studentId), eq(guardianLinks.active, true))),
  );
  if (!link) throw Errors.forbidden("see this student");
  return withTenant({ schoolId: link.schoolId, userId: claims.sub }, (tx) => fn(tx, link.schoolId));
}

export type AdminApiCtx = TeacherApiCtx & { sessionId: string | null };

/**
 * REST calls with an admin-panel token: the person must still be active staff with a role
 * that opens the admin panel. Work happens in the school's current session.
 */
export async function withAdminApi<T>(claims: AccessClaims, fn: (tx: Tx, ctx: AdminApiCtx) => Promise<T>) {
  if (!claims.sch) throw Errors.forbidden("use the admin panel without a school");
  const school = await getSchoolById(claims.sch);
  if (!school || school.status === "suspended") throw Errors.forbidden("use this school");
  if (!(await staffMemberships(claims.sub)).some((m) => m.schoolId === school.id)) throw Errors.forbidden("use this school");
  return withTenant({ schoolId: school.id, userId: claims.sub }, async (tx) => {
    const [user] = await tx.select({ name: users.name }).from(users).where(eq(users.id, claims.sub));
    const session = await getCurrentSession(tx, school.id);
    const perms = await loadPermissionSet(tx, school.id, claims.sub, session?.id ?? null);
    if (!perms.canUseAdminPanel()) throw Errors.forbidden("use the admin panel");
    return fn(tx, { schoolId: school.id, userId: claims.sub, name: user?.name ?? "Staff", timeZone: school.timeZone, perms, sessionId: session?.id ?? null });
  });
}
