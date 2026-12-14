import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import "@/server/bootstrap";
import { db, type Tx } from "@/server/db/client";
import { withTenant, withUser } from "@/server/db/tenant";
import { users } from "@/server/core/identity/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { studentYears, type StudentYear } from "@/server/core/academics/years";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { schools } from "@/server/core/platform/schema";
import { getClient } from "@/server/core/platform/schools";
import { Errors } from "@/server/core/http/errors";
import { requireClaims } from "@/server/auth/web";
import { CHILD_COOKIE, YEAR_COOKIE } from "@/server/auth/cookies";
import { photoSrc } from "@/server/core/files";
import { PRIVACY_NOTICE_VERSION } from "@/server/core/privacy/notice";
import { studentOfLogin } from "@/server/core/identity/student-login";
import { translator } from "@/lib/i18n";
import { todayISO } from "@/lib/dates";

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
  /** nothing can be sent or changed: the child has left, or a past year is being looked at */
  readOnly: boolean;
  /** the years the parent can look at, newest first (the current one, then past ones) */
  years: StudentYear[];
  /** the year on screen; sessionId, sectionId and classLabel above are that year's */
  year: StudentYear | null;
  /** a past year is on screen (read-only) */
  pastYear: boolean;
  /** this is the student's own login: their own record, read-only, no switcher */
  studentLogin: boolean;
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
  // a student's own login (doc: "Sees only their own record, no switcher")
  const student = claims.knd === "student";

  let links: { studentId: string; schoolId: string; relation: string; active: boolean }[];
  if (student) {
    const own = await studentOfLogin(user.id);
    if (!own?.on || !allowed.has(own.studentId)) redirect("/family/login/student");
    links = [{ studentId: own.studentId, schoolId: own.schoolId, relation: "self", active: true }];
  } else {
    links = await withUser(user.id, (tx) =>
      tx.select().from(guardianLinks).where(and(eq(guardianLinks.userId, user.id), inArray(guardianLinks.studentId, [...allowed]))),
    );
  }
  const bySchool = new Map<string, typeof links>();
  for (const l of links) bySchool.set(l.schoolId, [...(bySchool.get(l.schoolId) ?? []), l]);

  const schoolRows = bySchool.size ? await db.select().from(schools).where(inArray(schools.id, [...bySchool.keys()])) : [];
  const today = todayISO();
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
      const years = await studentYears(tx, school.id, studentRows.map((s) => s.id), today);
      return { session, modules, studentRows, years };
    });
    for (const s of rows.studentRows) {
      const link = schoolLinks.find((l) => l.studentId === s.id)!;
      const years = rows.years.get(s.id) ?? [];
      const e = years.find((y) => y.current);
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
        classLabel: e?.classLabel ?? null,
        className: e?.className ?? null,
        school: { id: school.id, name: school.name, shortName: school.shortName, logoUrl: school.logoUrl, brandColor: school.brandColor, code: school.code },
        modules: [...rows.modules],
        readOnly: student || !link.active,
        years,
        year: e ?? null,
        pastYear: false,
        studentLogin: student,
      });
    }
  }
  children.sort((a, b) => a.school.name.localeCompare(b.school.name) || a.firstName.localeCompare(b.firstName));
  if (!children.length) redirect(student ? "/family/login/student" : "/family/login");

  const jar = await cookies();
  const pickedId = jar.get(CHILD_COOKIE)?.value;
  const at = Math.max(0, children.findIndex((c) => c.id === pickedId));
  const child = withYear(children[at], jar.get(YEAR_COOKIE)?.value);
  children[at] = child;
  const branded = client?.schoolId ? children.find((c) => c.schoolId === client.schoolId)?.school ?? null : null;

  // the parent's own language for every screen (switchable on the More screen)
  const t = translator(user.preferredLanguage);
  return { claims, user, client, children, child, branded, isCommonApp: !client?.schoolId, t, student };
});

/** What the year picker needs about a child. */
export function yearPicker(c: Child) {
  return {
    studentId: c.id,
    childName: c.firstName,
    years: c.years.map((y) => ({ sessionId: y.sessionId, name: y.name, current: y.current, classLabel: y.classLabel })),
    selected: c.year?.sessionId ?? null,
  };
}

/** "Today" for the year on screen: today, or the last day of the past year being looked at. */
export const asOfDay = (c: Child) => c.year?.asOf ?? todayISO();

/** The picked child as seen in the past year the parent chose, if any (read-only). */
export function withYear(child: Child, picked: string | undefined): Child {
  const [studentId, sessionId] = picked?.split(":") ?? [];
  if (studentId !== child.id) return child;
  const y = child.years.find((x) => x.sessionId === sessionId && !x.current);
  if (!y) return child;
  return { ...child, sessionId: y.sessionId, sectionId: y.sectionId, classLabel: y.classLabel, className: y.className, year: y, pastYear: true, readOnly: true };
}

/**
 * The family context for every screen behind the privacy notice. A parent who
 * has not read the current notice is sent to it first (doc: DPDP, first login).
 * The check sits here, close to the data, not in a layout: layouts do not
 * re-render on navigation. A student's own login skips it: the parent who set the password
 * has read it.
 */
export const getFamilyContext = cache(async () => {
  const ctx = await loadFamilyContext();
  if (!ctx.student && ctx.user.privacyNoticeVersion !== PRIVACY_NOTICE_VERSION) redirect("/family/privacy");
  return ctx;
});

/** A parent's own screens (requests, notices, notifications): a student's login goes home instead. */
export async function getParentContext() {
  const ctx = await getFamilyContext();
  if (ctx.student) redirect("/family");
  return ctx;
}

/** Why nothing can be changed for this child, for Errors.forbidden. */
export function readOnlyWhy(child: Child, formerStudent: string) {
  return child.pastYear ? "change a past school year" : child.studentLogin ? "change anything from a student login" : formerStudent;
}

export type FamilyContext = Awaited<ReturnType<typeof loadFamilyContext>>;

/** Run a query for one of the parent's children, under that child's own school scope. */
export async function withChild<T>(studentId: string, fn: (tx: Tx, child: Child, ctx: FamilyContext) => Promise<T>): Promise<T> {
  const ctx = await getFamilyContext();
  const child = ctx.children.find((c) => c.id === studentId);
  if (!child || !(ctx.claims.stu ?? []).includes(studentId)) throw Errors.forbidden("see this student");
  return withTenant({ schoolId: child.schoolId, userId: ctx.user.id }, (tx) => fn(tx, child, ctx));
}
