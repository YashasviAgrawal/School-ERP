import { and, asc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { emit } from "@/server/core/events/emit";
import { students } from "@/server/core/people/schema";
import { todayISO } from "@/lib/dates";
import { academicSessions, classes, enrollments, sections } from "./schema";
import { ensureWritable, heldInSection, record, shiftDate, type AcademicActor } from "./common";

function clamp(date: string, from: string, to: string) {
  return date < from ? from : date > to ? to : date;
}

async function sectionWithClass(tx: Tx, schoolId: string, sectionId: string) {
  const [sec] = await tx
    .select({ id: sections.id, name: sections.name, sessionId: sections.sessionId, classId: sections.classId, classShort: classes.shortName, capacity: sections.capacity })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, sectionId)));
  if (!sec) throw Errors.notFound("Section");
  return sec;
}

/**
 * Place a student in a section for that section's session. A student has at
 * most one active enrollment per session: moving mid-year closes the old one
 * ("transferred") the day before and opens the new one, so attendance history
 * stays with the section it happened in.
 */
export async function enrollStudent(
  tx: Tx,
  actor: AcademicActor,
  input: { studentId: string; sectionId: string; fromDate?: string; rollNumber?: number | null },
  opts: { silent?: boolean } = {},
) {
  const sec = await sectionWithClass(tx, actor.schoolId, input.sectionId);
  const session = await ensureWritable(tx, actor, sec.sessionId);
  const [student] = await tx.select().from(students).where(and(eq(students.schoolId, actor.schoolId), eq(students.id, input.studentId)));
  if (!student || student.deletedAt) throw Errors.notFound("Student");
  if (student.status !== "active") throw Errors.conflict("STUDENT_NOT_ACTIVE", `${student.firstName} is no longer an active student.`);

  const fromDate = clamp(input.fromDate ?? todayISO(), session.startDate, session.endDate);
  const [current] = await tx
    .select()
    .from(enrollments)
    .where(and(eq(enrollments.studentId, student.id), eq(enrollments.sessionId, session.id), eq(enrollments.status, "active")));
  if (current?.sectionId === sec.id) return current;

  let movedFrom: string | null = null;
  if (current) {
    const old = await sectionWithClass(tx, actor.schoolId, current.sectionId);
    movedFrom = `${old.classShort}-${old.name}`;
    if (fromDate <= current.fromDate) {
      // Same-day correction: the old placement never really happened.
      await tx.delete(enrollments).where(eq(enrollments.id, current.id));
    } else {
      await tx.update(enrollments).set({ status: "transferred", toDate: shiftDate(fromDate, -1) }).where(eq(enrollments.id, current.id));
    }
  }

  const roll =
    input.rollNumber ??
    (
      await tx
        .select({ next: sql<number>`coalesce(max(${enrollments.rollNumber}), 0)::int + 1` })
        .from(enrollments)
        .where(and(eq(enrollments.sectionId, sec.id), eq(enrollments.status, "active")))
    )[0].next;
  const [row] = await tx
    .insert(enrollments)
    .values({ schoolId: actor.schoolId, sessionId: session.id, studentId: student.id, sectionId: sec.id, rollNumber: roll, fromDate, outcome: current?.outcome ?? null })
    .returning();

  await emit(tx, actor.schoolId, "StudentEnrolled", { studentId: student.id, sectionId: sec.id, sessionId: session.id });
  const name = [student.firstName, student.lastName].filter(Boolean).join(" ");
  if (!opts.silent)
    await record(tx, actor, movedFrom ? "enrollment.moved" : "enrollment.created", movedFrom ? `Moved ${name} from ${movedFrom} to ${sec.classShort}-${sec.name}` : `Placed ${name} in ${sec.classShort}-${sec.name} (${session.name})`, {
    entity: "student",
    entityId: student.id,
    after: { section: `${sec.classShort}-${sec.name}`, fromDate, rollNumber: roll },
    closed: session.status === "closed",
  });
  return row;
}

/** A student leaves the school mid-year (TC issued): enrollment closes, the student becomes "left". */
export async function withdrawStudent(tx: Tx, actor: AcademicActor, input: { studentId: string; date: string; reason: string }) {
  if (input.reason.trim().length < 3) throw Errors.validation("Give a short reason, e.g. Family moved to Pune.");
  const [student] = await tx.select().from(students).where(and(eq(students.schoolId, actor.schoolId), eq(students.id, input.studentId)));
  if (!student) throw Errors.notFound("Student");
  if (student.status !== "active") throw Errors.conflict("STUDENT_NOT_ACTIVE", "This student has already left.");
  const active = await tx.select().from(enrollments).where(and(eq(enrollments.studentId, student.id), eq(enrollments.status, "active")));
  for (const e of active) {
    const session = await ensureWritable(tx, actor, e.sessionId);
    if (session.status === "upcoming") await tx.delete(enrollments).where(eq(enrollments.id, e.id));
    else await tx.update(enrollments).set({ status: "left", toDate: input.date < e.fromDate ? e.fromDate : input.date }).where(eq(enrollments.id, e.id));
  }
  await tx.update(students).set({ status: "left", leftAt: input.date, leftReason: input.reason.trim() }).where(eq(students.id, student.id));
  await emit(tx, actor.schoolId, "StudentLeft", { studentId: student.id, date: input.date });
  await record(tx, actor, "student.left", `${student.firstName} left the school`, { entity: "student", entityId: student.id, reason: input.reason.trim(), after: { date: input.date } });
}

/** Students in a section, in roll-number order (for a closed session: who finished the year there). */
export async function sectionRoster(tx: Tx, schoolId: string, sectionId: string) {
  return tx
    .select({
      enrollmentId: enrollments.id,
      studentId: students.id,
      admissionNo: students.admissionNo,
      firstName: students.firstName,
      lastName: students.lastName,
      gender: students.gender,
      photoUrl: students.photoUrl,
      rollNumber: enrollments.rollNumber,
      outcome: enrollments.outcome,
    })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sectionId, sectionId), heldInSection(enrollments, academicSessions.endDate)))
    .orderBy(sql`${enrollments.rollNumber} nulls last`, asc(students.firstName), asc(students.lastName));
}

/**
 * Number every section of a session 1…n: alphabetically, or keeping the order
 * students had last year (new arrivals go to the end, alphabetically).
 */
export async function assignRollNumbers(tx: Tx, actor: AcademicActor, sessionId: string, mode: "alphabetical" | "previous") {
  const session = await ensureWritable(tx, actor, sessionId);
  type Row = { id: string; section_id: string; first_name: string; last_name: string | null; prev_roll: number | null };
  const rows: Row[] = await tx.execute<Row>(sql`
    select e.id, e.section_id, s.first_name, s.last_name,
      (select p.roll_number from enrollments p
        where p.student_id = e.student_id and p.session_id <> e.session_id and p.roll_number is not null
        order by p.from_date desc limit 1) as prev_roll
    from enrollments e join students s on s.id = e.student_id
    where e.school_id = ${actor.schoolId} and e.session_id = ${sessionId} and e.status = 'active'`);
  const bySection = new Map<string, Row[]>();
  for (const r of rows) bySection.set(r.section_id, [...(bySection.get(r.section_id) ?? []), r]);
  const name = (r: Row) => `${r.first_name} ${r.last_name ?? ""}`.toLowerCase();
  for (const list of bySection.values()) {
    list.sort((a, b) =>
      mode === "previous" && (a.prev_roll !== null || b.prev_roll !== null)
        ? (a.prev_roll ?? 10_000) - (b.prev_roll ?? 10_000) || name(a).localeCompare(name(b))
        : name(a).localeCompare(name(b)),
    );
    for (let i = 0; i < list.length; i++) await tx.update(enrollments).set({ rollNumber: i + 1 }).where(eq(enrollments.id, list[i].id));
  }
  await record(tx, actor, "enrollment.roll_numbers", `Assigned roll numbers for ${session.name} (${mode === "alphabetical" ? "alphabetical" : "last year's order"})`, {
    entity: "session",
    entityId: sessionId,
    after: { sections: bySection.size, students: rows.length },
  });
  return { sections: bySection.size, students: rows.length };
}
