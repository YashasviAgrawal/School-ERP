import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import "@/server/bootstrap";
import { db, type Tx } from "@/server/db/client";
import { withTenant } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { staff } from "@/server/core/people/schema";
import { roles, userRoles } from "@/server/core/rbac/schema";
import { listSessions } from "@/server/core/academics/sessions";
import { loadPermissionSet, type PermissionSet } from "@/server/core/rbac/engine";
import { getSchoolById } from "@/server/core/platform/schools";
import { Errors } from "@/server/core/http/errors";
import { requireClaims } from "@/server/auth/web";
import { SESSION_PICK_COOKIE } from "@/server/auth/cookies";

/** Everything an admin-panel page needs about who is signed in, scoped to one school. */
export const getAdminContext = cache(async () => {
  const claims = await requireClaims("admin");
  const school = claims.sch ? await getSchoolById(claims.sch) : null;
  if (!school || school.status === "suspended") redirect("/admin/login");
  const [user] = await db.select().from(users).where(eq(users.id, claims.sub));
  if (!user) redirect("/admin/login");
  const picked = (await cookies()).get(`${SESSION_PICK_COOKIE}_${school.id}`)?.value;

  const data = await withTenant({ schoolId: school.id, userId: user.id }, async (tx) => {
    const sessions = await listSessions(tx, school.id);
    const current = sessions.find((s) => s.status === "current") ?? null;
    const selected = sessions.find((s) => s.id === picked) ?? current ?? sessions[0] ?? null;
    const perms = await loadPermissionSet(tx, school.id, user.id, selected?.id ?? null);
    const [member] = await tx.select().from(staff).where(and(eq(staff.schoolId, school.id), eq(staff.userId, user.id)));
    const myRoles = await tx
      .select({ id: roles.id, name: roles.name, color: roles.color })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(and(eq(userRoles.schoolId, school.id), eq(userRoles.userId, user.id)));
    return { sessions, current, selected, perms, member: member ?? null, myRoles };
  });

  if (!data.perms.canUseAdminPanel()) redirect("/teacher");

  return {
    claims,
    school,
    user,
    staff: data.member,
    roles: data.myRoles,
    perms: data.perms as PermissionSet,
    sessions: data.sessions,
    currentSession: data.current,
    session: data.selected,
    /** Viewing a closed session: read-only unless the person can correct closed sessions. */
    readOnly: data.selected?.status === "closed" && !data.perms.has("session.edit_closed"),
  };
});

export type AdminContext = Awaited<ReturnType<typeof getAdminContext>>;

/** Run a query/mutation for the signed-in admin, inside their school's tenant scope. */
export async function withAdmin<T>(fn: (tx: Tx, ctx: AdminContext) => Promise<T>): Promise<T> {
  const ctx = await getAdminContext();
  return withTenant({ schoolId: ctx.school.id, userId: ctx.user.id }, (tx) => fn(tx, ctx));
}

export function assertCan(ctx: { perms: PermissionSet }, key: string, what?: string) {
  if (!ctx.perms.has(key)) throw Errors.forbidden(what);
}

export function assertWritable(ctx: AdminContext) {
  if (ctx.session?.status === "closed" && !ctx.perms.has("session.edit_closed")) throw Errors.sessionClosed();
}
