import { and, eq, inArray } from "drizzle-orm";
import { api } from "@/server/http/api";
import { withTenant, withUser } from "@/server/db/tenant";
import { guardianLinks, students } from "@/server/core/people/schema";
import { classes, enrollments, sections } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { studentYears, yearJson } from "@/server/core/academics/years";
import { todayISO } from "@/lib/dates";
import { db } from "@/server/db/client";
import { schools } from "@/server/core/platform/schema";
import { studentOfLogin } from "@/server/core/identity/student-login";

/**
 * GET /api/family/v1/me/children — children this login may see; feeds the sibling switch.
 * Each child's `years` (newest first) feed the year picker: this one, and every past year they
 * were in the school. Pass a past year's `sessionId` as `?session=` to the student endpoints.
 * A student's own login (`kind: "student"`) gets just that student and no switcher.
 */
export const GET = api({ surface: "family" }, async ({ claims }) => {
  const ids = claims!.stu ?? [];
  const kind = claims!.knd === "student" ? ("student" as const) : ("parent" as const);
  if (!ids.length) return { kind, children: [] };
  const own = claims!.knd === "student" ? await studentOfLogin(claims!.sub) : null;
  const links = own
    ? own.on && ids.includes(own.studentId)
      ? [{ studentId: own.studentId, schoolId: own.schoolId }]
      : []
    : await withUser(claims!.sub, (tx) => tx.select().from(guardianLinks).where(and(eq(guardianLinks.userId, claims!.sub), inArray(guardianLinks.studentId, ids))));
  const schoolIds = [...new Set(links.map((l) => l.schoolId))];
  const schoolRows = await db.select().from(schools).where(inArray(schools.id, schoolIds));
  const children = [];
  for (const school of schoolRows) {
    const mine = links.filter((l) => l.schoolId === school.id).map((l) => l.studentId);
    const { rows, years } = await withTenant({ schoolId: school.id, userId: claims!.sub }, async (tx) => {
      const session = await getCurrentSession(tx, school.id);
      const years = await studentYears(tx, school.id, mine, todayISO(school.timeZone));
      const rows = await tx
        .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, photoUrl: students.photoUrl, admissionNo: students.admissionNo, section: sections.name, className: classes.shortName })
        .from(students)
        .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, "active"), session ? eq(enrollments.sessionId, session.id) : undefined))
        .leftJoin(sections, eq(sections.id, enrollments.sectionId))
        .leftJoin(classes, eq(classes.id, sections.classId))
        .where(inArray(students.id, mine));
      return { rows, years };
    });
    for (const r of rows)
      children.push({
        id: r.id,
        name: [r.firstName, r.lastName].filter(Boolean).join(" "),
        photoUrl: r.photoUrl,
        admissionNo: r.admissionNo,
        classLabel: r.className ? `${r.className}-${r.section}` : null,
        school: { id: school.id, name: school.name, logoUrl: school.logoUrl, brandColor: school.brandColor },
        years: (years.get(r.id) ?? []).map(yearJson),
      });
  }
  return { kind, children };
});
