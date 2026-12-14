import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { classes, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { dayInfo, sessionOn } from "@/server/core/calendar";
import { notify } from "@/server/core/notifications";
import { ensureWritable, record, type AcademicActor } from "@/server/core/academics/common";
import { attendanceCovers } from "@/server/modules/attendance/schema";
import { addDays, fmtDate } from "@/lib/dates";
import { clock12, isoDay, overlaps } from "@/lib/timetable";
import { listSchedules, periodTime, scheduleFor, slotRows, type Schedule, type SlotRow } from "./service";
import { ABSENCE_REASONS, substitutions, teacherAbsences, timetableSlots, type AbsenceReason } from "./schema";

/**
 * Substitution (doc, Timetable: "Later: substitution, assigning a free teacher for a day
 * when one is absent"). The office marks a teacher away for a school day; each of their
 * lessons that day can go to a teacher who is free at that time (by clock time, so the
 * junior and senior wings' different bells are respected), and a class teacher's register
 * can go to a cover. Covers are told in the teacher app at once.
 */

export const ABSENCE_LABEL: Record<AbsenceReason, string> = { leave: "On leave", sick: "Unwell", duty: "On school duty", training: "At a training", other: "Away" };
const ABSENCE_LABEL_HI: Record<AbsenceReason, string> = { leave: "छुट्टी पर", sick: "अस्वस्थ", duty: "स्कूल ड्यूटी पर", training: "प्रशिक्षण में", other: "अनुपस्थित" };

/** How far ahead the office can plan covers. */
const AHEAD_DAYS = 60;

type Lesson = SlotRow & { start: string; end: string; staffId: string };
type Busy = { start: string; end: string; what: string; substitutionId?: string };

export type CoverCandidate = {
  id: string;
  name: string;
  /** free at that time and in school */
  free: boolean;
  /** why not: "Teaches 6-A Maths", "Covering 8-B", "Away today" */
  why: string | null;
  /** teaches this class already (the children know them) */
  knowsClass: boolean;
  /** teaches the same subject elsewhere */
  sameSubject: boolean;
  /** lessons and covers that day */
  load: number;
};

/* ------------------------------------------------------------------ reading */

async function teacherPool(tx: Tx, schoolId: string, sessionId: string) {
  const people = await tx
    .select({ id: staff.id, userId: staff.userId, name: users.name, designation: staff.designation })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(
      and(
        eq(staff.schoolId, schoolId),
        eq(staff.status, "active"),
        isNull(staff.deletedAt),
        sql`(exists (select 1 from ${teacherAssignments} ta where ta.staff_id = ${staff.id} and ta.session_id = ${sessionId} and ta.status = 'active')
          or exists (select 1 from ${timetableSlots} ts where ts.staff_id = ${staff.id} and ts.session_id = ${sessionId}))`,
      ),
    )
    .orderBy(asc(users.name));
  const assigned = await tx
    .select({ staffId: teacherAssignments.staffId, sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, subject: subjects.name })
    .from(teacherAssignments)
    .leftJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
    .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, sessionId), eq(teacherAssignments.status, "active")));
  return { people, assigned };
}

async function loadDay(tx: Tx, schoolId: string, sessionId: string, date: string) {
  const weekday = isoDay(date);
  const schedules = await listSchedules(tx, schoolId, sessionId);
  const rows = await slotRows(tx, schoolId, and(eq(timetableSlots.sessionId, sessionId), eq(timetableSlots.day, weekday), sql`${timetableSlots.staffId} IS NOT NULL`));
  const lessons: Lesson[] = [];
  for (const r of rows) {
    const sch = scheduleFor(schedules, r.classId);
    const t = sch?.days.includes(weekday) ? periodTime(sch, r.periodNo) : null;
    if (t) lessons.push({ ...r, ...t, staffId: r.teacher!.id });
  }
  lessons.sort((a, b) => a.start.localeCompare(b.start) || a.sectionLabel.localeCompare(b.sectionLabel));
  const [absences, subs, covers] = await Promise.all([
    tx
      .select({ id: teacherAbsences.id, staffId: teacherAbsences.staffId, reason: teacherAbsences.reason, note: teacherAbsences.note, name: users.name, designation: staff.designation, userId: staff.userId })
      .from(teacherAbsences)
      .innerJoin(staff, eq(staff.id, teacherAbsences.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(teacherAbsences.schoolId, schoolId), eq(teacherAbsences.date, date)))
      .orderBy(asc(users.name)),
    tx
      .select({
        id: substitutions.id,
        sectionId: substitutions.sectionId,
        classId: sections.classId,
        periodNo: substitutions.periodNo,
        absentStaffId: substitutions.absentStaffId,
        substituteStaffId: substitutions.substituteStaffId,
        note: substitutions.note,
        name: users.name,
        userId: staff.userId,
      })
      .from(substitutions)
      .innerJoin(sections, eq(sections.id, substitutions.sectionId))
      .innerJoin(staff, eq(staff.id, substitutions.substituteStaffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(substitutions.schoolId, schoolId), eq(substitutions.date, date))),
    tx
      .select({ id: attendanceCovers.id, sectionId: attendanceCovers.sectionId, staffId: attendanceCovers.staffId, name: users.name })
      .from(attendanceCovers)
      .innerJoin(staff, eq(staff.id, attendanceCovers.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(attendanceCovers.schoolId, schoolId), eq(attendanceCovers.date, date))),
  ]);
  const away = new Set(absences.map((a) => a.staffId));
  // what each teacher is doing at each time that day: their own lessons (unless away) and the covers they took
  const busy = new Map<string, Busy[]>();
  const add = (id: string, b: Busy) => busy.set(id, [...(busy.get(id) ?? []), b]);
  for (const l of lessons) if (!away.has(l.staffId)) add(l.staffId, { start: l.start, end: l.end, what: `Teaches ${l.sectionLabel}${l.subject ? ` ${l.subject.name}` : ""}` });
  const labels = await sectionLabels(tx, schoolId, subs.map((s) => s.sectionId));
  for (const s of subs) {
    const t = periodTime(scheduleFor(schedules, s.classId), s.periodNo);
    if (t) add(s.substituteStaffId, { ...t, what: `Covering ${labels.get(s.sectionId) ?? "a class"}`, substitutionId: s.id });
  }
  return { weekday, schedules, lessons, absences, subs, covers, away, busy };
}

async function sectionLabels(tx: Tx, schoolId: string, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), inArray(sections.id, [...new Set(ids)])));
  return new Map(rows.map((r) => [r.id, `${r.short}-${r.name}`]));
}

type Day = Awaited<ReturnType<typeof loadDay>>;
type Pool = Awaited<ReturnType<typeof teacherPool>>;

function loadOf(day: Day, staffId: string) {
  return day.away.has(staffId) ? 0 : (day.busy.get(staffId)?.length ?? 0);
}

/** Every teacher, best first, for one lesson: free ones that know the class or the subject, with the lightest day. */
function rank(day: Day, pool: Pool, lesson: Lesson, keepSubstitutionId?: string): CoverCandidate[] {
  const subjectName = lesson.subject?.name.toLowerCase() ?? null;
  const out = pool.people
    .filter((p) => p.id !== lesson.staffId)
    .map((p) => {
      const mine = pool.assigned.filter((a) => a.staffId === p.id);
      const clash = (day.busy.get(p.id) ?? []).find((b) => b.substitutionId !== keepSubstitutionId && overlaps(b, lesson));
      const why = day.away.has(p.id) ? "Away today" : clash ? clash.what : null;
      return {
        id: p.id,
        name: p.name,
        free: !why,
        why,
        knowsClass: mine.some((a) => a.sectionId === lesson.sectionId),
        sameSubject: !!subjectName && mine.some((a) => a.subject?.toLowerCase() === subjectName),
        load: loadOf(day, p.id),
      };
    });
  return out.sort(
    (a, b) =>
      Number(b.free) - Number(a.free) ||
      Number(b.knowsClass) - Number(a.knowsClass) ||
      Number(b.sameSubject) - Number(a.sameSubject) ||
      a.load - b.load ||
      a.name.localeCompare(b.name),
  );
}

/** Class teacher of each section (active assignments), by section. */
function classTeachers(pool: Pool) {
  return new Map(pool.assigned.filter((a) => !a.subjectId).map((a) => [a.sectionId, a.staffId]));
}

/** The admin's day: who is away, each of their lessons with its cover (or candidates), and the registers to hand over. */
export async function substitutionDay(tx: Tx, schoolId: string, date: string, today: string) {
  const session = await sessionOn(tx, schoolId, date);
  if (!session) return { date, today, session: null, day: { date, kind: "outside_session" as const }, editable: false, away: [], teachers: [], summary: { away: 0, lessons: 0, covered: 0, registers: 0, registersCovered: 0 } };
  const info = await dayInfo(tx, schoolId, date, null, session);
  const [day, pool] = await Promise.all([loadDay(tx, schoolId, session.id, date), teacherPool(tx, schoolId, session.id)]);
  const ct = classTeachers(pool);
  const labels = await sectionLabels(tx, schoolId, [...ct.keys()]);

  const away = day.absences.map((a) => {
    const lessons = day.lessons
      .filter((l) => l.staffId === a.staffId)
      .map((l) => {
        const sub = day.subs.find((s) => s.sectionId === l.sectionId && s.periodNo === l.periodNo);
        return {
          sectionId: l.sectionId,
          sectionLabel: l.sectionLabel,
          periodNo: l.periodNo,
          start: l.start,
          end: l.end,
          subject: l.subject,
          label: l.label,
          cover: sub ? { substitutionId: sub.id, staffId: sub.substituteStaffId, name: sub.name, note: sub.note } : null,
          candidates: rank(day, pool, l, sub?.id),
        };
      });
    const registers = [...ct.entries()]
      .filter(([, staffId]) => staffId === a.staffId)
      .map(([sectionId]) => {
        const cover = day.covers.find((c) => c.sectionId === sectionId);
        // the teacher of the class's first lesson that day (or its cover) is the natural one to take the register
        const first = day.lessons.find((l) => l.sectionId === sectionId);
        const suggestedId = !first ? null : !day.away.has(first.staffId) ? first.staffId : (day.subs.find((x) => x.sectionId === sectionId && x.periodNo === first.periodNo)?.substituteStaffId ?? null);
        const candidates = pool.people
          .filter((p) => p.id !== a.staffId)
          .map((p) => ({
            id: p.id,
            name: p.name,
            free: !day.away.has(p.id),
            why: day.away.has(p.id) ? "Away today" : null,
            knowsClass: pool.assigned.some((x) => x.staffId === p.id && x.sectionId === sectionId),
            sameSubject: false,
            load: loadOf(day, p.id),
          }))
          .sort((x, y) => Number(y.free) - Number(x.free) || Number(y.knowsClass) - Number(x.knowsClass) || x.load - y.load || x.name.localeCompare(y.name));
        return { sectionId, label: labels.get(sectionId) ?? "Class", cover: cover ? { staffId: cover.staffId, name: cover.name } : null, suggestedId, candidates };
      });
    return { id: a.id, staff: { id: a.staffId, name: a.name, designation: a.designation }, reason: a.reason as AbsenceReason, note: a.note, lessons, registers };
  });

  const lessons = away.flatMap((a) => a.lessons);
  const registers = away.flatMap((a) => a.registers);
  const editable = info.kind === "working" && date >= today && session.status !== "closed";
  return {
    date,
    today,
    session: { id: session.id, name: session.name, status: session.status },
    day: info,
    editable,
    away,
    teachers: pool.people.map((p) => ({
      id: p.id,
      name: p.name,
      designation: p.designation,
      away: day.away.has(p.id),
      lessons: day.lessons.filter((l) => l.staffId === p.id).length,
      covers: day.subs.filter((s) => s.substituteStaffId === p.id).length,
      classTeacherOf: [...ct.entries()].filter(([, s]) => s === p.id).map(([sectionId]) => labels.get(sectionId) ?? ""),
    })),
    summary: {
      away: away.length,
      lessons: lessons.length,
      covered: lessons.filter((l) => l.cover).length,
      registers: registers.length,
      registersCovered: registers.filter((r) => r.cover).length,
    },
  };
}

/* ------------------------------------------------------------------ writing */

const IsoDate = z.iso.date("Pick a date.");

async function writableDay(tx: Tx, actor: AcademicActor, date: string, today: string) {
  if (date < today) throw Errors.validation("That day has passed. Covers are arranged for today or a day ahead.");
  if (date > addDays(today, AHEAD_DAYS)) throw Errors.validation(`Covers can be arranged up to ${AHEAD_DAYS} days ahead.`);
  const session = await sessionOn(tx, actor.schoolId, date);
  if (!session) throw Errors.validation("That day is outside the school year.");
  await ensureWritable(tx, actor, session.id);
  const info = await dayInfo(tx, actor.schoolId, date, null, session);
  if (info.kind === "holiday") throw Errors.validation(`No school that day: ${info.title ?? "holiday"}.`);
  if (info.kind !== "working") throw Errors.validation("No school that day.");
  return session;
}

/** One cover changes hands at a time per teacher and day, so two offices can't double-book someone. */
async function lockTeacherDay(tx: Tx, staffId: string, date: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`cover:${staffId}:${date}`}, 0))`);
}

function when(date: string, l: { periodNo: number; start: string; end: string }, lang?: "hi") {
  return lang === "hi"
    ? `${fmtDate(date, "weekday", "hi")}, पीरियड ${l.periodNo} (${clock12(l.start)}–${clock12(l.end)})`
    : `${fmtDate(date, "weekday")}, period ${l.periodNo} (${clock12(l.start)}–${clock12(l.end)})`;
}

async function tellCover(
  tx: Tx,
  schoolId: string,
  userId: string,
  kind: "new" | "cancelled",
  date: string,
  l: { sectionLabel: string; periodNo: number; start: string; end: string; subject: { name: string } | null },
  forName: string,
  note?: string | null,
) {
  const what = `${l.sectionLabel}${l.subject ? ` ${l.subject.name}` : ""}`;
  await notify(tx, schoolId, [{ userId }], {
    audience: "teacher",
    type: kind === "new" ? "timetable.cover" : "timetable.cover_cancelled",
    title: kind === "new" ? `Cover: ${what}` : `Cover cancelled: ${what}`,
    body: kind === "new" ? `${when(date, l)}, for ${forName}.${note ? ` ${note}` : ""}` : `${when(date, l)}. You are no longer needed for this lesson.`,
    hi: {
      title: kind === "new" ? `कवर: ${what}` : `कवर रद्द: ${what}`,
      body: kind === "new" ? `${when(date, l, "hi")}, ${forName} की जगह।${note ? ` ${note}` : ""}` : `${when(date, l, "hi")}। इस पीरियड में अब आपकी ज़रूरत नहीं है।`,
    },
    link: "/teacher/timetable#covers",
    tone: kind === "new" ? "info" : "warning",
    data: { date },
  });
}

async function tellRegister(tx: Tx, schoolId: string, userId: string, kind: "new" | "cancelled", date: string, sectionId: string, label: string) {
  await notify(tx, schoolId, [{ userId }], {
    audience: "teacher",
    type: kind === "new" ? "timetable.register_cover" : "timetable.register_cover_cancelled",
    title: kind === "new" ? `Take ${label}'s register` : `${label}'s register: no longer yours`,
    body: kind === "new" ? `${fmtDate(date, "weekday")}. The class teacher is away; you mark attendance for the day.` : `${fmtDate(date, "weekday")}. Someone else takes it now.`,
    hi: {
      title: kind === "new" ? `${label} की हाज़िरी लें` : `${label} की हाज़िरी: अब आपकी नहीं`,
      body: kind === "new" ? `${fmtDate(date, "weekday", "hi")}। कक्षा अध्यापक अनुपस्थित हैं; उस दिन की हाज़िरी आप लेंगे।` : `${fmtDate(date, "weekday", "hi")}। अब इसे कोई और लेगा।`,
    },
    link: `/teacher/attendance/${sectionId}`,
    tone: kind === "new" ? "info" : "warning",
  });
}

async function staffRows(tx: Tx, schoolId: string, ids: string[]) {
  if (!ids.length) return [];
  return tx
    .select({ id: staff.id, userId: staff.userId, name: users.name })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), inArray(staff.id, ids), eq(staff.status, "active"), isNull(staff.deletedAt)));
}

export const awayInput = z.object({
  date: IsoDate,
  staffIds: z.array(z.string().uuid()).min(1, "Pick at least one teacher.").max(60),
  reason: z.enum(ABSENCE_REASONS),
  note: z.string().trim().max(200).nullish(),
});
export type AwayInput = z.input<typeof awayInput>;

/** Mark teachers away for a day. Covers they had been given that day are handed back. */
export async function markAway(tx: Tx, actor: AcademicActor, raw: AwayInput, today: string) {
  const input = parseInput(awayInput, raw);
  const session = await writableDay(tx, actor, input.date, today);
  const ids = [...new Set(input.staffIds)];
  const people = await staffRows(tx, actor.schoolId, ids);
  if (people.length !== ids.length) throw Errors.notFound("Teacher");
  for (const p of people) await lockTeacherDay(tx, p.id, input.date);
  const added = await tx
    .insert(teacherAbsences)
    .values(people.map((p) => ({ schoolId: actor.schoolId, sessionId: session.id, staffId: p.id, date: input.date, reason: input.reason, note: input.note || null, createdBy: actor.userId })))
    .onConflictDoNothing()
    .returning({ id: teacherAbsences.id, staffId: teacherAbsences.staffId });
  // someone away can't cover: their covers that day go back to the list
  const dropped = await tx
    .delete(substitutions)
    .where(and(eq(substitutions.schoolId, actor.schoolId), eq(substitutions.date, input.date), inArray(substitutions.substituteStaffId, ids)))
    .returning({ id: substitutions.id });
  const droppedRegisters = await tx
    .delete(attendanceCovers)
    .where(and(eq(attendanceCovers.schoolId, actor.schoolId), eq(attendanceCovers.date, input.date), inArray(attendanceCovers.staffId, ids)))
    .returning({ id: attendanceCovers.id });
  for (const a of added) {
    const p = people.find((x) => x.id === a.staffId)!;
    await record(tx, actor, "timetable.teacher_away", `Marked ${p.name} away on ${fmtDate(input.date)} (${ABSENCE_LABEL[input.reason].toLowerCase()})`, {
      entity: "teacher_absence",
      entityId: a.id,
      after: { date: input.date, reason: input.reason, note: input.note ?? null },
    });
  }
  return { added: added.length, already: people.length - added.length, coversHandedBack: dropped.length + droppedRegisters.length };
}

/** The teacher is in school after all: their covers that day are cancelled, and the covers told. */
export async function removeAway(tx: Tx, actor: AcademicActor, absenceId: string, today: string) {
  const [a] = await tx
    .select({ id: teacherAbsences.id, staffId: teacherAbsences.staffId, date: teacherAbsences.date, sessionId: teacherAbsences.sessionId, name: users.name })
    .from(teacherAbsences)
    .innerJoin(staff, eq(staff.id, teacherAbsences.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(teacherAbsences.schoolId, actor.schoolId), eq(teacherAbsences.id, absenceId)));
  if (!a) throw Errors.notFound("Absence");
  if (a.date < today) throw Errors.validation("That day has passed, so it stays on record.");
  await ensureWritable(tx, actor, a.sessionId);
  const day = await loadDay(tx, actor.schoolId, a.sessionId, a.date);
  const mine = day.subs.filter((s) => s.absentStaffId === a.staffId);
  for (const s of mine) {
    const l = day.lessons.find((x) => x.sectionId === s.sectionId && x.periodNo === s.periodNo);
    if (l) await tellCover(tx, actor.schoolId, s.userId, "cancelled", a.date, l, a.name);
  }
  if (mine.length) await tx.delete(substitutions).where(inArray(substitutions.id, mine.map((s) => s.id)));
  // registers of their own classes go back to them
  const own = await tx
    .select({ sectionId: teacherAssignments.sectionId })
    .from(teacherAssignments)
    .where(and(eq(teacherAssignments.schoolId, actor.schoolId), eq(teacherAssignments.staffId, a.staffId), eq(teacherAssignments.sessionId, a.sessionId), eq(teacherAssignments.status, "active"), isNull(teacherAssignments.subjectId)));
  const registers = own.length ? day.covers.filter((c) => own.some((o) => o.sectionId === c.sectionId)) : [];
  if (registers.length) {
    const labels = await sectionLabels(tx, actor.schoolId, registers.map((r) => r.sectionId));
    const who = await staffRows(tx, actor.schoolId, registers.map((r) => r.staffId));
    for (const r of registers) {
      const u = who.find((w) => w.id === r.staffId);
      if (u) await tellRegister(tx, actor.schoolId, u.userId, "cancelled", a.date, r.sectionId, labels.get(r.sectionId) ?? "Class");
    }
    await tx.delete(attendanceCovers).where(inArray(attendanceCovers.id, registers.map((r) => r.id)));
  }
  await tx.delete(teacherAbsences).where(eq(teacherAbsences.id, a.id));
  await record(tx, actor, "timetable.teacher_back", `${a.name} is in school on ${fmtDate(a.date)} after all${mine.length ? `; ${mine.length} cover${mine.length === 1 ? "" : "s"} cancelled` : ""}`, { entity: "teacher_absence", entityId: a.id });
  return { cancelled: mine.length + registers.length };
}

export const coverInput = z.object({
  date: IsoDate,
  sectionId: z.string().uuid(),
  periodNo: z.number().int().min(1).max(20),
  staffId: z.string().uuid(),
  note: z.string().trim().max(160).nullish(),
});
export type CoverInput = z.input<typeof coverInput>;

/** The absent teacher's lesson in this cell on that day, or a clear refusal. */
function lessonToCover(day: Day, sectionId: string, periodNo: number) {
  const l = day.lessons.find((x) => x.sectionId === sectionId && x.periodNo === periodNo);
  if (!l) throw Errors.notFound("Lesson");
  if (!day.away.has(l.staffId)) throw Errors.validation(`${l.teacher?.name ?? "The teacher"} isn't marked away that day. Mark them away first.`);
  return l;
}

/** Give one lesson to a teacher who is free then; the previous cover (if any) is told it's off. */
export async function assignCover(tx: Tx, actor: AcademicActor, raw: CoverInput, today: string) {
  const input = parseInput(coverInput, raw);
  const session = await writableDay(tx, actor, input.date, today);
  await lockTeacherDay(tx, input.staffId, input.date);
  const day = await loadDay(tx, actor.schoolId, session.id, input.date);
  const l = lessonToCover(day, input.sectionId, input.periodNo);
  const [who] = await staffRows(tx, actor.schoolId, [input.staffId]);
  if (!who) throw Errors.notFound("Teacher");
  if (who.id === l.staffId) throw Errors.validation("Pick someone other than the teacher who is away.");
  if (day.away.has(who.id)) throw Errors.validation(`${who.name} is away that day too.`);
  const before = day.subs.find((s) => s.sectionId === l.sectionId && s.periodNo === l.periodNo);
  const clash = (day.busy.get(who.id) ?? []).find((b) => b.substitutionId !== before?.id && overlaps(b, l));
  if (clash) throw Errors.conflict("TEACHER_BUSY", `${who.name} isn't free then: ${clash.what.charAt(0).toLowerCase()}${clash.what.slice(1)} at ${clock12(clash.start)}. Pick another teacher.`);
  if (before?.substituteStaffId === who.id && (before.note ?? null) === (input.note || null)) return { id: before.id, changed: false };
  const absentName = l.teacher?.name ?? "a colleague";
  let id: string;
  if (before) {
    await tx.update(substitutions).set({ substituteStaffId: who.id, note: input.note || null, createdBy: actor.userId }).where(eq(substitutions.id, before.id));
    id = before.id;
    if (before.substituteStaffId !== who.id) await tellCover(tx, actor.schoolId, before.userId, "cancelled", input.date, l, absentName);
  } else {
    const [row] = await tx
      .insert(substitutions)
      .values({ schoolId: actor.schoolId, sessionId: session.id, date: input.date, sectionId: l.sectionId, periodNo: l.periodNo, subjectId: l.subject?.id ?? null, absentStaffId: l.staffId, substituteStaffId: who.id, note: input.note || null, createdBy: actor.userId })
      .returning({ id: substitutions.id });
    id = row.id;
  }
  if (before?.substituteStaffId !== who.id) await tellCover(tx, actor.schoolId, who.userId, "new", input.date, l, absentName, input.note);
  await record(tx, actor, "timetable.cover_set", `${who.name} covers ${l.sectionLabel}${l.subject ? ` ${l.subject.name}` : ""}, period ${l.periodNo} on ${fmtDate(input.date)} for ${absentName}`, {
    entity: "substitution",
    entityId: id,
    before: before ? { staffId: before.substituteStaffId, name: before.name } : undefined,
    after: { staffId: who.id, name: who.name, note: input.note ?? null },
  });
  return { id, changed: true };
}

export async function removeCover(tx: Tx, actor: AcademicActor, substitutionId: string, today: string) {
  const [s] = await tx.select().from(substitutions).where(and(eq(substitutions.schoolId, actor.schoolId), eq(substitutions.id, substitutionId)));
  if (!s) throw Errors.notFound("Cover");
  await writableDay(tx, actor, s.date, today);
  const day = await loadDay(tx, actor.schoolId, s.sessionId, s.date);
  const row = day.subs.find((x) => x.id === s.id)!;
  const l = day.lessons.find((x) => x.sectionId === s.sectionId && x.periodNo === s.periodNo);
  await tx.delete(substitutions).where(eq(substitutions.id, s.id));
  if (l) await tellCover(tx, actor.schoolId, row.userId, "cancelled", s.date, l, l.teacher?.name ?? "a colleague");
  await record(tx, actor, "timetable.cover_removed", `Removed ${row.name}'s cover of period ${s.periodNo} on ${fmtDate(s.date)}`, { entity: "substitution", entityId: s.id });
  return { ok: true };
}

/**
 * Fill every lesson still without a cover with the best free teacher, one lesson at a
 * time in time order, so the same person isn't given two classes at once and the
 * load spreads. Lessons nobody is free for stay open.
 */
export async function autoCover(tx: Tx, actor: AcademicActor, date: string, today: string) {
  parseInput(IsoDate, date);
  const session = await writableDay(tx, actor, date, today);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`cover-day:${actor.schoolId}:${date}`}, 0))`);
  const [day, pool] = await Promise.all([loadDay(tx, actor.schoolId, session.id, date), teacherPool(tx, actor.schoolId, session.id)]);
  const open = day.lessons.filter((l) => day.away.has(l.staffId) && !day.subs.some((s) => s.sectionId === l.sectionId && s.periodNo === l.periodNo));
  let filled = 0;
  const people = new Map(pool.people.map((p) => [p.id, p]));
  for (const l of open) {
    const best = rank(day, pool, l).find((c) => c.free);
    if (!best) continue;
    const p = people.get(best.id)!;
    const [row] = await tx
      .insert(substitutions)
      .values({ schoolId: actor.schoolId, sessionId: session.id, date, sectionId: l.sectionId, periodNo: l.periodNo, subjectId: l.subject?.id ?? null, absentStaffId: l.staffId, substituteStaffId: p.id, createdBy: actor.userId })
      .onConflictDoNothing()
      .returning({ id: substitutions.id });
    if (!row) continue;
    day.busy.set(p.id, [...(day.busy.get(p.id) ?? []), { start: l.start, end: l.end, what: `Covering ${l.sectionLabel}`, substitutionId: row.id }]);
    await tellCover(tx, actor.schoolId, p.userId, "new", date, l, l.teacher?.name ?? "a colleague");
    filled++;
  }
  if (filled) await record(tx, actor, "timetable.cover_auto", `Filled ${filled} cover${filled === 1 ? "" : "s"} for ${fmtDate(date)} with suggested teachers`, { entity: "substitution" });
  return { filled, left: open.length - filled };
}

export const registerCoverInput = z.object({ date: IsoDate, sectionId: z.string().uuid(), staffId: z.string().uuid().nullable() });
export type RegisterCoverInput = z.input<typeof registerCoverInput>;

/** Hand a class's register for the day to a cover while its class teacher is away (or take it back). */
export async function setRegisterCover(tx: Tx, actor: AcademicActor, raw: RegisterCoverInput, today: string) {
  const input = parseInput(registerCoverInput, raw);
  const session = await writableDay(tx, actor, input.date, today);
  const [day, pool] = await Promise.all([loadDay(tx, actor.schoolId, session.id, input.date), teacherPool(tx, actor.schoolId, session.id)]);
  const classTeacher = classTeachers(pool).get(input.sectionId);
  const labels = await sectionLabels(tx, actor.schoolId, [input.sectionId]);
  const label = labels.get(input.sectionId);
  if (!label) throw Errors.notFound("Class");
  if (classTeacher && !day.away.has(classTeacher)) throw Errors.validation(`${label}'s class teacher is in school that day and takes the register.`);
  const before = day.covers.find((c) => c.sectionId === input.sectionId);
  if (input.staffId === (before?.staffId ?? null)) return { changed: false };
  const [who] = input.staffId ? await staffRows(tx, actor.schoolId, [input.staffId]) : [];
  if (input.staffId && !who) throw Errors.notFound("Teacher");
  if (who && day.away.has(who.id)) throw Errors.validation(`${who.name} is away that day too.`);
  if (before) {
    await tx.delete(attendanceCovers).where(eq(attendanceCovers.id, before.id));
    const [old] = await staffRows(tx, actor.schoolId, [before.staffId]);
    if (old) await tellRegister(tx, actor.schoolId, old.userId, "cancelled", input.date, input.sectionId, label);
  }
  if (who) {
    await tx.insert(attendanceCovers).values({ schoolId: actor.schoolId, sessionId: session.id, sectionId: input.sectionId, date: input.date, staffId: who.id, createdBy: actor.userId });
    await tellRegister(tx, actor.schoolId, who.userId, "new", input.date, input.sectionId, label);
  }
  await record(tx, actor, "timetable.register_cover", who ? `${who.name} takes ${label}'s register on ${fmtDate(input.date)}` : `No cover for ${label}'s register on ${fmtDate(input.date)}`, {
    entity: "attendance_cover",
    before: before ? { staffId: before.staffId, name: before.name } : undefined,
    after: who ? { staffId: who.id, name: who.name } : undefined,
  });
  return { changed: true };
}

/* ------------------------------------------------------------ teacher side */

export type CoverLesson = {
  id: string;
  date: string;
  periodNo: number;
  start: string;
  end: string;
  section: { id: string; label: string };
  subject: { id: string; name: string; color: string } | null;
  forName: string;
  note: string | null;
};

/** Lessons a teacher covers between two days (today and ahead in the app). */
export async function coversFor(tx: Tx, schoolId: string, staffId: string, from: string, to: string): Promise<CoverLesson[]> {
  const rows = await tx
    .select({
      id: substitutions.id,
      sessionId: substitutions.sessionId,
      date: substitutions.date,
      periodNo: substitutions.periodNo,
      sectionId: substitutions.sectionId,
      sectionName: sections.name,
      short: classes.shortName,
      classId: classes.id,
      subjectId: subjects.id,
      subjectName: subjects.name,
      subjectColor: subjects.color,
      note: substitutions.note,
      forName: users.name,
    })
    .from(substitutions)
    .innerJoin(sections, eq(sections.id, substitutions.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(subjects, eq(subjects.id, substitutions.subjectId))
    .innerJoin(staff, eq(staff.id, substitutions.absentStaffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(substitutions.schoolId, schoolId), eq(substitutions.substituteStaffId, staffId), gte(substitutions.date, from), lte(substitutions.date, to)));
  const schedules = new Map<string, Schedule[]>();
  const out: CoverLesson[] = [];
  for (const r of rows) {
    if (!schedules.has(r.sessionId)) schedules.set(r.sessionId, await listSchedules(tx, schoolId, r.sessionId));
    const t = periodTime(scheduleFor(schedules.get(r.sessionId)!, r.classId), r.periodNo);
    if (!t) continue;
    out.push({
      id: r.id,
      date: r.date,
      periodNo: r.periodNo,
      ...t,
      section: { id: r.sectionId, label: `${r.short}-${r.sectionName}` },
      subject: r.subjectId ? { id: r.subjectId, name: r.subjectName!, color: r.subjectColor! } : null,
      forName: r.forName,
      note: r.note,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

/** Registers a teacher takes between two days. */
export async function registerCoversFor(tx: Tx, schoolId: string, staffId: string, from: string, to: string) {
  const rows = await tx
    .select({ sectionId: attendanceCovers.sectionId, date: attendanceCovers.date, name: sections.name, short: classes.shortName })
    .from(attendanceCovers)
    .innerJoin(sections, eq(sections.id, attendanceCovers.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(attendanceCovers.schoolId, schoolId), eq(attendanceCovers.staffId, staffId), gte(attendanceCovers.date, from), lte(attendanceCovers.date, to)))
    .orderBy(asc(attendanceCovers.date));
  return rows.map((r) => ({ sectionId: r.sectionId, date: r.date, label: `${r.short}-${r.name}` }));
}

/** Whether a teacher is marked away on a day, and who covers each of their lessons. */
export async function awayDay(tx: Tx, schoolId: string, staffId: string, date: string) {
  const [a] = await tx
    .select({ reason: teacherAbsences.reason, note: teacherAbsences.note })
    .from(teacherAbsences)
    .where(and(eq(teacherAbsences.schoolId, schoolId), eq(teacherAbsences.staffId, staffId), eq(teacherAbsences.date, date)));
  if (!a) return null;
  const covers = await tx
    .select({ sectionId: substitutions.sectionId, periodNo: substitutions.periodNo, name: users.name })
    .from(substitutions)
    .innerJoin(staff, eq(staff.id, substitutions.substituteStaffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(substitutions.schoolId, schoolId), eq(substitutions.absentStaffId, staffId), eq(substitutions.date, date)));
  return { reason: a.reason as AbsenceReason, label: ABSENCE_LABEL[a.reason as AbsenceReason], labelHi: ABSENCE_LABEL_HI[a.reason as AbsenceReason], note: a.note, coveredBy: new Map(covers.map((c) => [`${c.sectionId}:${c.periodNo}`, c.name])) };
}

/** Substitutions of a day for the Excel export. */
export async function substitutionRows(tx: Tx, schoolId: string, date: string, today: string) {
  const d = await substitutionDay(tx, schoolId, date, today);
  return d.away.flatMap((a) =>
    a.lessons.map((l) => ({
      away: a.staff.name,
      reason: ABSENCE_LABEL[a.reason],
      period: l.periodNo,
      time: `${clock12(l.start)}–${clock12(l.end)}`,
      class: l.sectionLabel,
      subject: l.subject?.name ?? l.label ?? "",
      cover: l.cover?.name ?? "",
      note: l.cover?.note ?? "",
    })),
  );
}
