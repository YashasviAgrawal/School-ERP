import { and, eq, isNull, ne } from "drizzle-orm";
import { withTenant, withUser } from "@/server/db/tenant";
import { guardianLinks, staff } from "@/server/core/people/schema";
import { schools } from "@/server/core/platform/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import type { AppClient } from "@/server/core/platform/schools";

/**
 * Scope builder (doc "What each app shows"): at login the server collects the
 * user's links, keeps only those the app's client allows, and issues a token
 * for that scope. A School A token can never contain a School B student.
 */

export async function staffMemberships(userId: string) {
  return withUser(userId, (tx) =>
    tx
      .select({
        staffId: staff.id,
        schoolId: staff.schoolId,
        designation: staff.designation,
        schoolName: schools.name,
        schoolCode: schools.code,
        logoUrl: schools.logoUrl,
        brandColor: schools.brandColor,
      })
      .from(staff)
      .innerJoin(schools, eq(schools.id, staff.schoolId))
      .where(and(eq(staff.userId, userId), eq(staff.status, "active"), isNull(staff.deletedAt), ne(schools.status, "suspended"))),
  );
}

export async function familyScope(userId: string, client: AppClient) {
  const today = new Date().toISOString().slice(0, 10);
  const links = await withUser(userId, (tx) =>
    tx
      .select({
        studentId: guardianLinks.studentId,
        schoolId: guardianLinks.schoolId,
        active: guardianLinks.active,
        accessUntil: guardianLinks.accessUntil,
        schoolStatus: schools.status,
      })
      .from(guardianLinks)
      .innerJoin(schools, eq(schools.id, guardianLinks.schoolId))
      .where(eq(guardianLinks.userId, userId)),
  );
  const allowed = links.filter(
    (l) =>
      l.schoolStatus !== "suspended" &&
      (l.active || (l.accessUntil != null && l.accessUntil >= today)) &&
      (client.schoolId == null || l.schoolId === client.schoolId),
  );
  return {
    studentIds: [...new Set(allowed.map((l) => l.studentId))],
    schoolIds: [...new Set(allowed.map((l) => l.schoolId))],
  };
}

/** Permissions for a staff member in a school, for the current session. */
export async function staffPermissions(userId: string, schoolId: string) {
  return withTenant({ schoolId, userId }, async (tx) => {
    const session = await getCurrentSession(tx, schoolId);
    return loadPermissionSet(tx, schoolId, userId, session?.id ?? null);
  });
}
