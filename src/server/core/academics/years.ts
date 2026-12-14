import { and, desc, eq, inArray, ne } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { academicSessions, classes, enrollments, sections } from "./schema";

/**
 * The school years a parent can look at for a child (doc, rules for session-wise data: "Apps
 * open in the current session. The admin panel and the student/parent app have a session
 * picker to view past years, read-only"). That is the current session, and every earlier one
 * the child was enrolled in.
 */
export type StudentYear = {
  sessionId: string;
  name: string;
  startDate: string;
  endDate: string;
  current: boolean;
  /** the child's section that year (the last one, after a mid-year change); null when not placed */
  sectionId: string | null;
  classLabel: string | null;
  className: string | null;
  /**
   * The day the year is seen from: today in the current year; in a past year its last day, or
   * the day the child left. Screens use it in place of "today", so nothing after it shows.
   */
  asOf: string;
};

export async function studentYears(tx: Tx, schoolId: string, studentIds: string[], today: string): Promise<Map<string, StudentYear[]>> {
  const out = new Map<string, StudentYear[]>(studentIds.map((id) => [id, []]));
  if (!studentIds.length) return out;
  const sessions = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, schoolId), ne(academicSessions.status, "upcoming")))
    .orderBy(desc(academicSessions.startDate));
  if (!sessions.length) return out;
  const enr = await tx
    .select({
      studentId: enrollments.studentId,
      sessionId: enrollments.sessionId,
      sectionId: enrollments.sectionId,
      status: enrollments.status,
      fromDate: enrollments.fromDate,
      toDate: enrollments.toDate,
      sectionName: sections.name,
      short: classes.shortName,
      className: classes.name,
    })
    .from(enrollments)
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(enrollments.schoolId, schoolId), inArray(enrollments.studentId, studentIds), inArray(enrollments.sessionId, sessions.map((s) => s.id))))
    .orderBy(desc(enrollments.fromDate));

  for (const studentId of studentIds) {
    const years: StudentYear[] = [];
    for (const s of sessions) {
      const current = s.status === "current";
      const mine = enr.filter((e) => e.studentId === studentId && e.sessionId === s.id);
      // this year: the section the child is in now; an earlier year: the last one they were in
      const e = current ? mine.find((x) => x.status === "active") : mine[0];
      if (!current && !e) continue;
      const end = [s.endDate, e?.toDate && !current ? e.toDate : null, today].filter((d): d is string => !!d).sort()[0];
      years.push({
        sessionId: s.id,
        name: s.name,
        startDate: s.startDate,
        endDate: s.endDate,
        current,
        sectionId: e?.sectionId ?? null,
        classLabel: e ? `${e.short}-${e.sectionName}` : null,
        className: e?.className ?? null,
        asOf: current ? today : end,
      });
    }
    out.set(studentId, years);
  }
  return out;
}

/**
 * The year one REST call is about: `?session=<id>` when the app asks for one of the child's
 * years, otherwise this one. A session the child wasn't in is "not found". Null when the
 * school has no year yet.
 */
export async function yearFor(tx: Tx, schoolId: string, studentId: string, asked: string | null, today: string): Promise<StudentYear | null> {
  const years = (await studentYears(tx, schoolId, [studentId], today)).get(studentId) ?? [];
  if (!asked) return years.find((y) => y.current) ?? null;
  const y = years.find((x) => x.sessionId === asked);
  if (!y) throw Errors.notFound("School year");
  return y;
}

/** How a year looks in REST answers. Past years are read-only. */
export const yearJson = (y: StudentYear | null) =>
  y && { sessionId: y.sessionId, name: y.name, startDate: y.startDate, endDate: y.endDate, current: y.current, readOnly: !y.current, classLabel: y.classLabel, asOf: y.asOf };
