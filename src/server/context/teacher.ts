import { cache } from "react";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import "@/server/bootstrap";
import { db, type Tx } from "@/server/db/client";
import { withTenant } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { staff } from "@/server/core/people/schema";
import { classes, sections, subjects } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { loadPermissionSet, type PermissionSet } from "@/server/core/rbac/engine";
import { getSchoolById } from "@/server/core/platform/schools";
import { staffMemberships } from "@/server/core/identity/scope";
import { requireClaims } from "@/server/auth/web";
import { photoSrc } from "@/server/core/files";
import { translator } from "@/lib/i18n";

export type TeachingSection = {
  sectionId: string;
  label: string;
  className: string;
  classOrder: number;
  isClassTeacher: boolean;
  subjects: { id: string; name: string; color: string }[];
};

/** The teacher app: one school at a time, only the teacher's own classes. */
export const getTeacherContext = cache(async () => {
  const claims = await requireClaims("teacher");
  const school = claims.sch ? await getSchoolById(claims.sch) : null;
  if (!school || school.status === "suspended") redirect("/teacher/login");
  const [user] = await db.select().from(users).where(eq(users.id, claims.sub));
  if (!user) redirect("/teacher/login");
  const memberships = await staffMemberships(user.id);
  // Deactivated here (or removed): the token may still be valid, the membership is not.
  if (!memberships.some((m) => m.schoolId === school.id)) redirect("/teacher/login");

  const data = await withTenant({ schoolId: school.id, userId: user.id }, async (tx) => {
    const session = await getCurrentSession(tx, school.id);
    const perms = await loadPermissionSet(tx, school.id, user.id, session?.id ?? null);
    const [member] = await tx.select().from(staff).where(and(eq(staff.schoolId, school.id), eq(staff.userId, user.id)));
    const sectionIds = new Set([...perms.assignments.classTeacherOf, ...perms.assignments.subjectsBySection.keys()]);
    let teaching: TeachingSection[] = [];
    if (sectionIds.size) {
      const rows = await tx
        .select({ id: sections.id, name: sections.name, className: classes.name, short: classes.shortName, order: classes.displayOrder })
        .from(sections)
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(inArray(sections.id, [...sectionIds]))
        .orderBy(asc(classes.displayOrder), asc(sections.name));
      const subjectIds = [...perms.assignments.subjectsBySection.values()].flatMap((s) => [...s]);
      const subjectRows = subjectIds.length
        ? await tx.select({ id: subjects.id, name: subjects.name, color: subjects.color }).from(subjects).where(inArray(subjects.id, subjectIds))
        : [];
      const subjectMap = new Map(subjectRows.map((s) => [s.id, s]));
      teaching = rows.map((r) => ({
        sectionId: r.id,
        label: `${r.short}-${r.name}`,
        className: r.className,
        classOrder: r.order,
        isClassTeacher: perms.assignments.classTeacherOf.has(r.id),
        subjects: [...(perms.assignments.subjectsBySection.get(r.id) ?? [])].map((id) => subjectMap.get(id)!).filter(Boolean),
      }));
    }
    return { session, perms, member: member ?? null, teaching };
  });

  return {
    claims,
    school,
    // photoUrl here is ready for <img>: the photo the school (or the teacher) uploaded, else the account's own
    user: { ...user, photoUrl: photoSrc(data.member?.photoUrl) ?? photoSrc(user.photoUrl) },
    staff: data.member,
    perms: data.perms as PermissionSet,
    session: data.session,
    teaching: data.teaching,
    memberships,
    // the teacher's own language for every screen (switchable on More)
    t: translator(user.preferredLanguage),
  };
});

export type TeacherContext = Awaited<ReturnType<typeof getTeacherContext>>;

export async function withTeacher<T>(fn: (tx: Tx, ctx: TeacherContext) => Promise<T>): Promise<T> {
  const ctx = await getTeacherContext();
  return withTenant({ schoolId: ctx.school.id, userId: ctx.user.id }, (tx) => fn(tx, ctx));
}
