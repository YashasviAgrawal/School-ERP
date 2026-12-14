import { and, asc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { audit } from "@/server/core/audit";
import { Errors } from "@/server/core/http/errors";
import { getSetting } from "@/server/core/settings";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { academicSessions, classes, enrollments, sections, subjects } from "@/server/core/academics/schema";
import { students } from "@/server/core/people/schema";
import { DEFAULT_SCALES, scaleProblems, sortBands, type GradeBand } from "@/lib/grades";
import { gradingScales } from "./schema";

/** Anyone working with tests, papers or marks — a teacher in the app or the office. */
export type MarksActor = {
  schoolId: string;
  userId: string;
  name: string;
  ip?: string | null;
  perms: PermissionSet;
  timeZone: string;
  surface: "teacher" | "admin";
  canEditClosed?: boolean;
};

/** The person behind a page or action, as the marks rules see them. */
export function actorFrom(ctx: { school: { id: string; timeZone: string }; user: { id: string; name: string }; perms: PermissionSet }, surface: "teacher" | "admin", ip?: string | null): MarksActor {
  return { schoolId: ctx.school.id, userId: ctx.user.id, name: ctx.user.name, ip, perms: ctx.perms, timeZone: ctx.school.timeZone, surface, canEditClosed: ctx.perms.has("session.edit_closed") };
}

export async function act(
  tx: Tx,
  actor: Pick<MarksActor, "schoolId" | "userId" | "name" | "ip" | "surface">,
  action: string,
  summary: string,
  entity: string,
  entityId: string,
  extra: { before?: unknown; after?: unknown; reason?: string } = {},
) {
  await audit(tx, { schoolId: actor.schoolId, actorId: actor.userId, actorName: actor.name, surface: actor.surface, action, entity, entityId, summary, ip: actor.ip, ...extra });
}

export async function sectionInfo(tx: Tx, schoolId: string, sectionId: string) {
  const [row] = await tx
    .select({
      id: sections.id,
      name: sections.name,
      classId: classes.id,
      className: classes.name,
      short: classes.shortName,
      classOrder: classes.displayOrder,
      sessionId: sections.sessionId,
      sessionStatus: academicSessions.status,
      sessionStart: academicSessions.startDate,
      sessionEnd: academicSessions.endDate,
    })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(academicSessions, eq(academicSessions.id, sections.sessionId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, sectionId)));
  if (!row) throw Errors.notFound("Class");
  return { ...row, label: `${row.short}-${row.name}` };
}

export async function subjectOf(tx: Tx, schoolId: string, subjectId: string, section: { classId: string; sessionId: string; label: string }) {
  const [s] = await tx
    .select({ id: subjects.id, name: subjects.name, color: subjects.color })
    .from(subjects)
    .where(and(eq(subjects.schoolId, schoolId), eq(subjects.id, subjectId), eq(subjects.classId, section.classId), eq(subjects.sessionId, section.sessionId)));
  if (!s) throw Errors.validation(`That subject isn't taught in Class ${section.label}.`);
  return s;
}

/** Students in the section on that day, in roll-number order. */
export async function rosterOn(tx: Tx, schoolId: string, sectionId: string, date: string) {
  return tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, photoUrl: students.photoUrl, rollNumber: enrollments.rollNumber })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        eq(enrollments.sectionId, sectionId),
        lte(enrollments.fromDate, date),
        or(isNull(enrollments.toDate), gte(enrollments.toDate, date)),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName), asc(students.lastName));
}

export const fullName = (s: { firstName: string; lastName: string | null }) => [s.firstName, s.lastName].filter(Boolean).join(" ");

/** The school's grading scale; until the office edits it, the one for its report-card format. */
export async function getScale(tx: Tx, schoolId: string): Promise<{ name: string; bands: GradeBand[]; custom: boolean }> {
  const [row] = await tx.select().from(gradingScales).where(eq(gradingScales.schoolId, schoolId));
  if (row) return { name: row.name, bands: sortBands(row.bands), custom: true };
  const template = await getSetting(tx, schoolId, "marks.reportCardTemplate");
  const d = DEFAULT_SCALES[template] ?? DEFAULT_SCALES.cbse;
  return { name: d.name, bands: sortBands(d.bands), custom: false };
}

/** Marks per student must fit the paper: 0 to max, in steps of 0.25 at most. */
export function checkValue(value: number, max: number, who: string) {
  if (!Number.isFinite(value) || value < 0) throw Errors.validation(`${who}: marks can't be negative.`);
  if (value > max) throw Errors.validation(`${who}: ${value} is more than the maximum (${max}).`);
  if (Math.round(value * 100) !== value * 100) throw Errors.validation(`${who}: use at most two decimal places.`);
}

/** The office's edits to the grading scale; an empty list goes back to the board's default. */
export async function saveScale(
  tx: Tx,
  actor: { schoolId: string; userId: string; name: string; ip?: string | null },
  input: { name: string; bands: GradeBand[] } | null,
) {
  const before = await getScale(tx, actor.schoolId);
  if (!input) {
    await tx.delete(gradingScales).where(eq(gradingScales.schoolId, actor.schoolId));
    await act(tx, { ...actor, surface: "admin" }, "marks.scale_reset", "Reset the grading scale to the report-card format's default", "grading_scale", actor.schoolId, { before: before.bands });
    return getScale(tx, actor.schoolId);
  }
  const bands = sortBands(input.bands.map((b) => ({ min: Number(b.min), grade: b.grade.trim(), remark: b.remark?.trim() || null })));
  const problem = scaleProblems(bands);
  if (problem) throw Errors.validation(problem);
  const name = input.name.trim() || "School scale";
  await tx
    .insert(gradingScales)
    .values({ schoolId: actor.schoolId, name, bands })
    .onConflictDoUpdate({ target: gradingScales.schoolId, set: { name, bands, updatedAt: new Date() } });
  await act(tx, { ...actor, surface: "admin" }, "marks.scale_saved", `Saved the grading scale “${name}” (${bands.map((b) => `${b.grade} ≥ ${b.min}%`).join(", ")})`, "grading_scale", actor.schoolId, {
    before: before.bands,
    after: bands,
  });
  return getScale(tx, actor.schoolId);
}
