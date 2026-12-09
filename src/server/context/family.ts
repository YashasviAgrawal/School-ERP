import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import "@/server/bootstrap";
import { db, type Tx } from "@/server/db/client";
import { withTenant, withUser } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { classes, enrollments, sections } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { schools } from "@/server/core/platform/schema";
import { getClient } from "@/server/core/platform/schools";
import { Errors } from "@/server/core/http/errors";
import { requireClaims } from "@/server/auth/web";
import { CHILD_COOKIE } from "@/server/auth/cookies";
import { photoSrc } from "@/server/core/files";
import { PRIVACY_NOTICE_VERSION } from "@/server/core/privacy/notice";
import { translator } from "@/lib/i18n";

export type Child = {
  id: string;
  schoolId: string;
  name: string;
  firstName: string;
  photoUrl: string | null;
  admissionNo: string;
  relation: string;
  sectionId: string | null;
  sessionId: string | null;
  classLabel: string | null;
  className: string | null;
  school: { id: string; name: string; shortName: string | null; logoUrl: string | null; brandColor: string; code: string };
  modules: string[];
  readOnly: boolean;
};

/**
 * Family endpoints are built around the student: every call names the student,
 * and the server checks that student is in the token's scope. Each child is
 * read under that child's own school scope.
 */
export const loadFamilyContext = cache(async () => {
  const claims = await requireClaims("family");
  const [user] = await db.select().from(users).where(eq(users.id, claims.sub));
  if (!user) redirect("/family/login");
  const client = await getClient(claims.cid);
  const allowed = new Set(claims.stu ?? []);

  const links = await withUser(user.id, (tx) =>
    tx.select().from(guardianLinks).where(and(eq(guardianLinks.userId, user.id), inArray(guardianLinks.studentId, [...allowed]))),
  );
  const bySchool = new Map<string, typeof links>();
  for (const l of links) bySchool.set(l.schoolId, [...(bySchool.get(l.schoolId) ?? []), l]);

  const schoolRows = bySchool.size ? await db.select().from(schools).where(inArray(schools.id, [...bySchool.keys()])) : [];
  const children: Child[] = [];
  for (const school of schoolRows) {
    const schoolLinks = bySchool.get(school.id)!;
    const rows = await withTenant({ schoolId: school.id, userId: user.id }, async (tx) => {
      const session = await getCurrentSession(tx, school.id);
      const modules = await loadEnabledModules(tx, school.id);
      const studentRows = await tx
        .select()
        .from(students)
        .where(inArray(students.id, schoolLinks.map((l) => l.studentId)));
      const enr = session
        ? await tx
            .select({ studentId: enrollments.studentId, sectionId: sections.id, sectionName: sections.name, className: classes.name, short: classes.shortName })
            .from(enrollments)
            .innerJoin(sections, eq(sections.id, enrollments.sectionId))
            .innerJoin(classes, eq(classes.id, sections.classId))
            .where(and(eq(enrollments.sessionId, session.id), eq(enrollments.status, "active"), inArray(enrollments.studentId, studentRows.map((s) => s.id))))
        : [];
      return { session, modules, studentRows, enr };
    });
    for (const s of rows.studentRows) {
      const link = schoolLinks.find((l) => l.studentId === s.id)!;
      const e = rows.enr.find((x) => x.studentId === s.id);
      children.push({
        id: s.id,
        schoolId: school.id,
        name: [s.firstName, s.lastName].filter(Boolean).join(" "),
        firstName: s.firstName,
        photoUrl: photoSrc(s.photoUrl),
        admissionNo: s.admissionNo,
        relation: link.relation,
        sectionId: e?.sectionId ?? null,
        sessionId: rows.session?.id ?? null,
        classLabel: e ? `${e.short}-${e.sectionName}` : null,
        className: e?.className ?? null,
        school: { id: school.id, name: school.name, shortName: school.shortName, logoUrl: school.logoUrl, brandColor: school.brandColor, code: school.code },
        modules: [...rows.modules],
        readOnly: !link.active,
      });
    }
  }
  children.sort((a, b) => a.school.name.localeCompare(b.school.name) || a.firstName.localeCompare(b.firstName));
  if (!children.length) redirect("/family/login");

  const pickedId = (await cookies()).get(CHILD_COOKIE)?.value;
  const child = children.find((c) => c.id === pickedId) ?? children[0];
  const branded = client?.schoolId ? children.find((c) => c.schoolId === client.schoolId)?.school ?? null : null;

  // the parent's own language for every screen (switchable on the More screen)
  const t = translator(user.preferredLanguage);
  return { claims, user, client, children, child, branded, isCommonApp: !client?.schoolId, t };
});

/**
 * The family context for every screen behind the privacy notice. A parent who
 * has not read the current notice is sent to it first (doc: DPDP, first login).
 * The check sits here, close to the data, not in a layout: layouts do not
 * re-render on navigation.
 */
export const getFamilyContext = cache(async () => {
  const ctx = await loadFamilyContext();
  if (ctx.user.privacyNoticeVersion !== PRIVACY_NOTICE_VERSION) redirect("/family/privacy");
  return ctx;
});

export type FamilyContext = Awaited<ReturnType<typeof loadFamilyContext>>;

/** Run a query for one of the parent's children, under that child's own school scope. */
export async function withChild<T>(studentId: string, fn: (tx: Tx, child: Child, ctx: FamilyContext) => Promise<T>): Promise<T> {
  const ctx = await getFamilyContext();
  const child = ctx.children.find((c) => c.id === studentId);
  if (!child || !(ctx.claims.stu ?? []).includes(studentId)) throw Errors.forbidden("see this student");
  return withTenant({ schoolId: child.schoolId, userId: ctx.user.id }, (tx) => fn(tx, child, ctx));
}
