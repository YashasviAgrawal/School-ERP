import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { academicSessions, classes, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { ensureWritable, record, type AcademicActor } from "@/server/core/academics/common";
import { DAY_NAMES, DAY_SHORT, clock12, overlaps, type BellRow, type Period } from "@/lib/timetable";
import { bellPeriods, bellSchedules, timetableSlots } from "./schema";

export type Schedule = {
  id: string;
  name: string;
  isDefault: boolean;
  classIds: string[];
  days: number[];
  rows: BellRow[];
  periodCount: number;
};

/* ---------------------------------------------------------- bell schedules */

export async function listSchedules(tx: Tx, schoolId: string, sessionId: string): Promise<Schedule[]> {
  const list = await tx
    .select()
    .from(bellSchedules)
    .where(and(eq(bellSchedules.schoolId, schoolId), eq(bellSchedules.sessionId, sessionId)))
    .orderBy(sql`${bellSchedules.isDefault} desc`, asc(bellSchedules.name));
  if (!list.length) return [];
  const rows = await tx
    .select()
    .from(bellPeriods)
    .where(inArray(
      bellPeriods.scheduleId,
      list.map((s) => s.id),
    ))
    .orderBy(asc(bellPeriods.position));
  return list.map((s) => {
    const mine = rows.filter((r) => r.scheduleId === s.id).map((r) => ({ kind: r.kind, periodNo: r.periodNo, label: r.label, start: r.startTime, end: r.endTime }));
    return { id: s.id, name: s.name, isDefault: s.isDefault, classIds: s.classIds, days: [...s.days].sort(), rows: mine, periodCount: mine.filter((r) => r.kind === "period").length };
  });
}

/** The schedule a class follows: the one that lists it, else the default. */
export function scheduleFor(schedules: Schedule[], classId: string) {
  return schedules.find((s) => s.classIds.includes(classId)) ?? schedules.find((s) => s.isDefault) ?? schedules[0] ?? null;
}

export function periodTime(schedule: Schedule | null, periodNo: number) {
  const r = schedule?.rows.find((x) => x.periodNo === periodNo);
  return r ? { start: r.start, end: r.end } : null;
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:40.");

export const scheduleInput = z.object({
  id: z.string().uuid().optional(),
  sessionId: z.string().uuid(),
  name: z.string().trim().min(2, "Give the schedule a name, like “Senior wing”.").max(40),
  classIds: z.array(z.string().uuid()).default([]),
  days: z.array(z.number().int().min(1).max(7)).min(1, "Pick at least one school day."),
  rows: z
    .array(z.object({ kind: z.enum(["period", "break"]), label: z.string().trim().max(30).nullish(), start: time, end: time }))
    .min(1, "Add at least one period.")
    .max(20, "A day can have at most 20 rows."),
});
export type ScheduleInput = z.input<typeof scheduleInput>;

/**
 * Create or replace a bell schedule. Choosing classes here moves them off any other
 * schedule. Cells that no longer exist (a period or a day removed) are cleared from
 * the timetables of the classes that follow it; the count is returned so the office
 * is told.
 */
export async function saveSchedule(tx: Tx, actor: AcademicActor, raw: ScheduleInput) {
  const input = parseInput(scheduleInput, raw);
  await ensureWritable(tx, actor, input.sessionId);
  input.rows.forEach((r, i) => {
    if (r.end <= r.start) throw Errors.validation(`Row ${i + 1}: the end time must be after the start time.`);
    const prev = input.rows[i - 1];
    if (prev && r.start < prev.end) throw Errors.validation(`Row ${i + 1} starts at ${clock12(r.start)}, before the row above ends (${clock12(prev.end)}).`);
  });
  if (!input.rows.some((r) => r.kind === "period")) throw Errors.validation("Add at least one teaching period.");

  const existing = await listSchedules(tx, actor.schoolId, input.sessionId);
  const self = input.id ? existing.find((s) => s.id === input.id) : null;
  if (input.id && !self) throw Errors.notFound("Bell schedule");
  if (existing.some((s) => s.id !== input.id && s.name.toLowerCase() === input.name.toLowerCase()))
    throw Errors.conflict("DUPLICATE", `There is already a schedule called “${input.name}”.`);
  const isDefault = self ? self.isDefault : existing.length === 0;
  const classIds = isDefault ? [] : [...new Set(input.classIds)];
  if (!isDefault && !classIds.length) throw Errors.validation("Pick the classes that follow this schedule.");

  for (const other of existing) {
    if (other.id === input.id) continue;
    const keep = other.classIds.filter((c) => !classIds.includes(c));
    if (keep.length !== other.classIds.length) await tx.update(bellSchedules).set({ classIds: keep, updatedAt: new Date() }).where(eq(bellSchedules.id, other.id));
  }

  let id = input.id;
  const values = { name: input.name, classIds, days: [...new Set(input.days)].sort(), updatedAt: new Date() };
  if (id) await tx.update(bellSchedules).set(values).where(and(eq(bellSchedules.schoolId, actor.schoolId), eq(bellSchedules.id, id)));
  else [{ id }] = await tx.insert(bellSchedules).values({ ...values, schoolId: actor.schoolId, sessionId: input.sessionId, isDefault }).returning({ id: bellSchedules.id });

  await tx.delete(bellPeriods).where(eq(bellPeriods.scheduleId, id!));
  let n = 0;
  await tx.insert(bellPeriods).values(
    input.rows.map((r, i) => ({
      schoolId: actor.schoolId,
      scheduleId: id!,
      position: i,
      kind: r.kind,
      periodNo: r.kind === "period" ? ++n : null,
      label: r.label || null,
      startTime: r.start,
      endTime: r.end,
    })),
  );
  const removed = await pruneSlots(tx, actor.schoolId, input.sessionId);
  await record(tx, actor, self ? "timetable.bells_updated" : "timetable.bells_created", `${self ? "Updated" : "Added"} the bell schedule “${input.name}” (${n} periods)`, {
    entity: "bell_schedule",
    entityId: id,
    before: self ? { rows: self.rows, days: self.days, classIds: self.classIds } : undefined,
    after: { rows: input.rows, days: values.days, classIds },
  });
  return { id: id!, removed };
}

export async function deleteSchedule(tx: Tx, actor: AcademicActor, scheduleId: string) {
  const [s] = await tx.select().from(bellSchedules).where(and(eq(bellSchedules.schoolId, actor.schoolId), eq(bellSchedules.id, scheduleId)));
  if (!s) throw Errors.notFound("Bell schedule");
  if (s.isDefault) throw Errors.conflict("DEFAULT_SCHEDULE", "Every class needs a schedule, so the main one can't be deleted. Edit its timings instead.");
  await ensureWritable(tx, actor, s.sessionId);
  await tx.delete(bellSchedules).where(eq(bellSchedules.id, scheduleId));
  const removed = await pruneSlots(tx, actor.schoolId, s.sessionId);
  await record(tx, actor, "timetable.bells_deleted", `Deleted the bell schedule “${s.name}”; its classes now follow the main schedule`, { entity: "bell_schedule", entityId: scheduleId });
  return { removed };
}

/** Clear cells that point at a period or a day a section's schedule no longer has. */
async function pruneSlots(tx: Tx, schoolId: string, sessionId: string) {
  const schedules = await listSchedules(tx, schoolId, sessionId);
  const secs = await tx.select({ id: sections.id, classId: sections.classId }).from(sections).where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)));
  let removed = 0;
  const bySchedule = new Map<Schedule, string[]>();
  for (const s of secs) {
    const sch = scheduleFor(schedules, s.classId);
    if (sch) bySchedule.set(sch, [...(bySchedule.get(sch) ?? []), s.id]);
  }
  for (const [sch, ids] of bySchedule) {
    const gone = await tx
      .delete(timetableSlots)
      .where(
        and(
          inArray(timetableSlots.sectionId, ids),
          sql`(${timetableSlots.periodNo} > ${sch.periodCount} OR NOT (${timetableSlots.day} = ANY(${sql.raw(`ARRAY[${sch.days.join(",")}]::int[]`)})))`,
        ),
      )
      .returning({ id: timetableSlots.id });
    removed += gone.length;
  }
  return removed;
}

/* ------------------------------------------------------------------- slots */

export async function sectionBasics(tx: Tx, schoolId: string, sectionId: string) {
  const [row] = await tx
    .select({
      id: sections.id,
      name: sections.name,
      room: sections.room,
      classId: classes.id,
      className: classes.name,
      short: classes.shortName,
      sessionId: sections.sessionId,
      sessionStatus: academicSessions.status,
    })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(academicSessions, eq(academicSessions.id, sections.sessionId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, sectionId)));
  if (!row) throw Errors.notFound("Class");
  return { ...row, label: `${row.short}-${row.name}` };
}

export type SlotRow = {
  id: string;
  sectionId: string;
  sectionLabel: string;
  classId: string;
  day: number;
  periodNo: number;
  subject: { id: string; name: string; color: string } | null;
  teacher: { id: string; name: string } | null;
  label: string | null;
};

export async function slotRows(tx: Tx, schoolId: string, where: SQL | undefined): Promise<SlotRow[]> {
  const teacherUser = alias(users, "teacher_user");
  const rows = await tx
    .select({
      id: timetableSlots.id,
      sectionId: timetableSlots.sectionId,
      sectionName: sections.name,
      short: classes.shortName,
      classId: classes.id,
      day: timetableSlots.day,
      periodNo: timetableSlots.periodNo,
      subjectId: subjects.id,
      subjectName: subjects.name,
      subjectColor: subjects.color,
      staffId: staff.id,
      staffName: teacherUser.name,
      label: timetableSlots.label,
    })
    .from(timetableSlots)
    .innerJoin(sections, eq(sections.id, timetableSlots.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(subjects, eq(subjects.id, timetableSlots.subjectId))
    .leftJoin(staff, eq(staff.id, timetableSlots.staffId))
    .leftJoin(teacherUser, eq(teacherUser.id, staff.userId))
    .where(and(eq(timetableSlots.schoolId, schoolId), where))
    .orderBy(asc(timetableSlots.day), asc(timetableSlots.periodNo));
  return rows.map((r) => ({
    id: r.id,
    sectionId: r.sectionId,
    sectionLabel: `${r.short}-${r.sectionName}`,
    classId: r.classId,
    day: r.day,
    periodNo: r.periodNo,
    subject: r.subjectId ? { id: r.subjectId, name: r.subjectName!, color: r.subjectColor! } : null,
    teacher: r.staffId ? { id: r.staffId, name: r.staffName ?? "Teacher" } : null,
    label: r.label,
  }));
}

/** Everything the admin grid needs for one section. */
export async function sectionTimetable(tx: Tx, schoolId: string, sectionId: string) {
  const section = await sectionBasics(tx, schoolId, sectionId);
  const schedules = await listSchedules(tx, schoolId, section.sessionId);
  const schedule = scheduleFor(schedules, section.classId);
  const [subjectRows, assigned, slots, others] = await Promise.all([
    tx
      .select({ id: subjects.id, name: subjects.name, color: subjects.color })
      .from(subjects)
      .where(and(eq(subjects.schoolId, schoolId), eq(subjects.sessionId, section.sessionId), eq(subjects.classId, section.classId)))
      .orderBy(asc(subjects.displayOrder), asc(subjects.name)),
    tx
      .select({ subjectId: teacherAssignments.subjectId, staffId: teacherAssignments.staffId, name: users.name })
      .from(teacherAssignments)
      .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sectionId, sectionId), eq(teacherAssignments.status, "active"))),
    slotRows(tx, schoolId, eq(timetableSlots.sectionId, sectionId)),
    slotRows(tx, schoolId, and(eq(timetableSlots.sessionId, section.sessionId), ne(timetableSlots.sectionId, sectionId), sql`${timetableSlots.staffId} IS NOT NULL`)),
  ]);
  const bySubject = new Map(assigned.filter((a) => a.subjectId).map((a) => [a.subjectId!, { id: a.staffId, name: a.name }]));
  const classTeacher = assigned.find((a) => !a.subjectId);

  // who is already teaching somewhere else at each of this section's periods
  const busy: Record<string, { staffId: string; where: string }[]> = {};
  if (schedule)
    for (const o of others) {
      const t = periodTime(scheduleFor(schedules, o.classId), o.periodNo);
      if (!t || !schedule.days.includes(o.day)) continue;
      for (const r of schedule.rows)
        if (r.periodNo && overlaps(t, r)) (busy[`${o.day}:${r.periodNo}`] ??= []).push({ staffId: o.teacher!.id, where: o.sectionLabel });
    }

  return {
    section,
    schedule,
    subjects: subjectRows.map((s) => ({ ...s, teacher: bySubject.get(s.id) ?? null })),
    classTeacher: classTeacher ? { id: classTeacher.staffId, name: classTeacher.name } : null,
    slots,
    busy,
  };
}

export async function teacherOptions(tx: Tx, schoolId: string) {
  return tx
    .select({ id: staff.id, name: users.name, designation: staff.designation })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)))
    .orderBy(asc(users.name));
}

/** The first lesson that clashes with putting `staffId` in this period, or null. */
export async function findClash(
  tx: Tx,
  schoolId: string,
  sessionId: string,
  staffId: string,
  day: number,
  at: { start: string; end: string },
  exceptSectionId: string,
  schedules?: Schedule[],
) {
  schedules ??= await listSchedules(tx, schoolId, sessionId);
  const rows = await slotRows(tx, schoolId, and(eq(timetableSlots.sessionId, sessionId), eq(timetableSlots.staffId, staffId), eq(timetableSlots.day, day), ne(timetableSlots.sectionId, exceptSectionId)));
  for (const r of rows) {
    const t = periodTime(scheduleFor(schedules, r.classId), r.periodNo);
    if (t && overlaps(t, at)) return { ...r, ...t };
  }
  return null;
}

function clashMessage(name: string, c: SlotRow & { start: string; end: string }) {
  return `${name} already teaches Class ${c.sectionLabel}${c.subject ? ` (${c.subject.name})` : ""} in period ${c.periodNo} on ${DAY_NAMES[c.day]}, ${clock12(c.start)}–${clock12(c.end)}. Pick another teacher or period.`;
}

export const slotInput = z.object({
  sectionId: z.string().uuid(),
  day: z.number().int().min(1).max(7),
  periodNo: z.number().int().min(1).max(20),
  subjectId: z.string().uuid().nullish(),
  staffId: z.string().uuid().nullish(),
  label: z.string().trim().max(30).nullish(),
});
export type SlotInput = z.input<typeof slotInput>;

/**
 * Put a lesson in a cell (or clear it). The acceptance rule from the design doc lives
 * here: a teacher who is already in another section at an overlapping time is refused
 * with a message that says where they are.
 */
export async function setSlot(tx: Tx, actor: AcademicActor, raw: SlotInput) {
  const input = parseInput(slotInput, raw);
  const section = await sectionBasics(tx, actor.schoolId, input.sectionId);
  await ensureWritable(tx, actor, section.sessionId);
  const schedules = await listSchedules(tx, actor.schoolId, section.sessionId);
  const schedule = scheduleFor(schedules, section.classId);
  if (!schedule) throw Errors.conflict("NO_BELL_SCHEDULE", "Set up the bell schedule (periods and timings) first.");
  if (!schedule.days.includes(input.day)) throw Errors.validation(`Class ${section.label} has no lessons on ${DAY_NAMES[input.day]}s.`);
  const at = periodTime(schedule, input.periodNo);
  if (!at) throw Errors.validation(`Class ${section.label} has only ${schedule.periodCount} periods.`);
  const where = `${DAY_NAMES[input.day]} period ${input.periodNo}`;

  const label = input.label || null;
  if (!input.subjectId && !input.staffId && !label) {
    const gone = await tx
      .delete(timetableSlots)
      .where(and(eq(timetableSlots.sectionId, input.sectionId), eq(timetableSlots.day, input.day), eq(timetableSlots.periodNo, input.periodNo)))
      .returning({ id: timetableSlots.id });
    if (gone.length) await record(tx, actor, "timetable.slot_cleared", `Cleared Class ${section.label} · ${where}`, { entity: "section", entityId: section.id });
    return { cleared: true };
  }

  let subjectName: string | null = null;
  if (input.subjectId) {
    const [s] = await tx
      .select({ name: subjects.name })
      .from(subjects)
      .where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.id, input.subjectId), eq(subjects.classId, section.classId), eq(subjects.sessionId, section.sessionId)));
    if (!s) throw Errors.validation(`That subject isn't taught in Class ${section.label}.`);
    subjectName = s.name;
  }
  let teacherName: string | null = null;
  if (input.staffId) {
    const [t] = await tx
      .select({ name: users.name, status: staff.status })
      .from(staff)
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(staff.schoolId, actor.schoolId), eq(staff.id, input.staffId), isNull(staff.deletedAt)));
    if (!t) throw Errors.notFound("Teacher");
    if (t.status !== "active") throw Errors.validation(`${t.name} is marked inactive.`);
    teacherName = t.name;
    // one save at a time per teacher, so two offices can't double-book them in parallel
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`timetable:${input.staffId}`}))`);
    const clash = await findClash(tx, actor.schoolId, section.sessionId, input.staffId, input.day, at, section.id, schedules);
    if (clash) throw Errors.conflict("TEACHER_CLASH", clashMessage(t.name, clash));
  }

  const values = { subjectId: input.subjectId ?? null, staffId: input.staffId ?? null, label, updatedAt: new Date() };
  const [row] = await tx
    .insert(timetableSlots)
    .values({ schoolId: actor.schoolId, sessionId: section.sessionId, sectionId: section.id, day: input.day, periodNo: input.periodNo, ...values })
    .onConflictDoUpdate({ target: [timetableSlots.sectionId, timetableSlots.day, timetableSlots.periodNo], set: values })
    .returning({ id: timetableSlots.id });
  const what = [subjectName ?? label, teacherName && `(${teacherName})`].filter(Boolean).join(" ");
  await record(tx, actor, "timetable.slot_set", `Class ${section.label} · ${where}: ${what}`, { entity: "section", entityId: section.id, after: values });
  return { id: row.id, cleared: false };
}

/**
 * Copy one day's lessons to other days of the same section. A cell whose teacher is
 * busy elsewhere at that time is skipped and reported, never double-booked.
 */
export async function copyDay(tx: Tx, actor: AcademicActor, input: { sectionId: string; fromDay: number; toDays: number[] }) {
  const section = await sectionBasics(tx, actor.schoolId, input.sectionId);
  await ensureWritable(tx, actor, section.sessionId);
  const schedules = await listSchedules(tx, actor.schoolId, section.sessionId);
  const schedule = scheduleFor(schedules, section.classId);
  if (!schedule) throw Errors.conflict("NO_BELL_SCHEDULE", "Set up the bell schedule first.");
  const from = await tx.select().from(timetableSlots).where(and(eq(timetableSlots.sectionId, section.id), eq(timetableSlots.day, input.fromDay)));
  if (!from.length) throw Errors.validation(`${DAY_NAMES[input.fromDay]} is empty, so there is nothing to copy.`);
  const targets = [...new Set(input.toDays)].filter((d) => d !== input.fromDay && schedule.days.includes(d));
  let copied = 0;
  const skipped: string[] = [];
  for (const day of targets) {
    await tx.delete(timetableSlots).where(and(eq(timetableSlots.sectionId, section.id), eq(timetableSlots.day, day)));
    for (const s of from) {
      const at = periodTime(schedule, s.periodNo);
      if (!at) continue;
      if (s.staffId) {
        const clash = await findClash(tx, actor.schoolId, section.sessionId, s.staffId, day, at, section.id, schedules);
        if (clash) {
          skipped.push(`${DAY_SHORT[day]} P${s.periodNo}: teacher busy in ${clash.sectionLabel}`);
          continue;
        }
      }
      await tx.insert(timetableSlots).values({ schoolId: actor.schoolId, sessionId: section.sessionId, sectionId: section.id, day, periodNo: s.periodNo, subjectId: s.subjectId, staffId: s.staffId, label: s.label });
      copied++;
    }
  }
  await record(tx, actor, "timetable.day_copied", `Copied Class ${section.label}'s ${DAY_NAMES[input.fromDay]} to ${targets.map((d) => DAY_NAMES[d]).join(", ")}`, {
    entity: "section",
    entityId: section.id,
    after: { copied, skipped },
  });
  return { copied, skipped, days: targets.length };
}

export async function clearDay(tx: Tx, actor: AcademicActor, sectionId: string, day: number) {
  const section = await sectionBasics(tx, actor.schoolId, sectionId);
  await ensureWritable(tx, actor, section.sessionId);
  const gone = await tx.delete(timetableSlots).where(and(eq(timetableSlots.sectionId, sectionId), eq(timetableSlots.day, day))).returning({ id: timetableSlots.id });
  if (gone.length) await record(tx, actor, "timetable.day_cleared", `Cleared Class ${section.label}'s ${DAY_NAMES[day]} (${gone.length} periods)`, { entity: "section", entityId: sectionId });
  return { cleared: gone.length };
}

/* ------------------------------------------------------------ read models */

/** How complete each section's timetable is — for the admin index. */
export async function sectionsOverview(tx: Tx, schoolId: string, sessionId: string) {
  const schedules = await listSchedules(tx, schoolId, sessionId);
  const secs = await tx
    .select({ id: sections.id, name: sections.name, classId: classes.id, className: classes.name, short: classes.shortName, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const counts = await tx
    .select({
      sectionId: timetableSlots.sectionId,
      filled: sql<number>`count(*)::int`,
      noTeacher: sql<number>`count(*) filter (where ${timetableSlots.subjectId} is not null and ${timetableSlots.staffId} is null)::int`,
    })
    .from(timetableSlots)
    .where(and(eq(timetableSlots.schoolId, schoolId), eq(timetableSlots.sessionId, sessionId)))
    .groupBy(timetableSlots.sectionId);
  const bySection = new Map(counts.map((c) => [c.sectionId, c]));
  return {
    schedules,
    sections: secs.map((s) => {
      const sch = scheduleFor(schedules, s.classId);
      const c = bySection.get(s.id);
      return {
        id: s.id,
        label: `${s.short}-${s.name}`,
        className: s.className,
        classId: s.classId,
        schedule: sch ? { id: sch.id, name: sch.name } : null,
        total: sch ? sch.days.length * sch.periodCount : 0,
        filled: c?.filled ?? 0,
        noTeacher: c?.noTeacher ?? 0,
      };
    }),
  };
}

export type DayPlan = { day: number; periods: (Period & { section: { id: string; label: string } })[] };

/** A teacher's week across every section they teach, each day in time order. */
export async function teacherWeek(tx: Tx, schoolId: string, sessionId: string, staffId: string) {
  const schedules = await listSchedules(tx, schoolId, sessionId);
  const rows = await slotRows(tx, schoolId, and(eq(timetableSlots.sessionId, sessionId), eq(timetableSlots.staffId, staffId)));
  const days = [...new Set(schedules.flatMap((s) => s.days))].sort();
  const plan: DayPlan[] = days.map((day) => ({ day, periods: [] }));
  for (const r of rows) {
    const t = periodTime(scheduleFor(schedules, r.classId), r.periodNo);
    const d = plan.find((p) => p.day === r.day);
    if (!t || !d) continue;
    d.periods.push({ periodNo: r.periodNo, start: t.start, end: t.end, subject: r.subject, teacher: r.teacher, label: r.label, section: { id: r.sectionId, label: r.sectionLabel } });
  }
  for (const d of plan) d.periods.sort((a, b) => a.start.localeCompare(b.start));
  // which bell rows to draw: the default schedule's, or the one most of their lessons follow
  const used = new Map<string, number>();
  for (const r of rows) {
    const s = scheduleFor(schedules, r.classId);
    if (s) used.set(s.id, (used.get(s.id) ?? 0) + 1);
  }
  const main = schedules.find((s) => s.id === [...used.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]) ?? schedules.find((s) => s.isDefault) ?? null;
  return { plan, schedule: main, total: rows.length };
}

/** A section's week for families and teachers: bell rows with the lesson in each period. */
export async function sectionWeek(tx: Tx, schoolId: string, sectionId: string) {
  const section = await sectionBasics(tx, schoolId, sectionId);
  const schedules = await listSchedules(tx, schoolId, section.sessionId);
  const schedule = scheduleFor(schedules, section.classId);
  const rows = await slotRows(tx, schoolId, eq(timetableSlots.sectionId, sectionId));
  const cell = new Map(rows.map((r) => [`${r.day}:${r.periodNo}`, r]));
  const days =
    schedule?.days.map((day) => ({
      day,
      rows: schedule.rows.map((b) => {
        const r = b.periodNo ? cell.get(`${day}:${b.periodNo}`) : undefined;
        return { ...b, subject: r?.subject ?? null, teacher: r?.teacher ?? null, slotLabel: r?.label ?? null };
      }),
    })) ?? [];
  return { section, schedule, days, filled: rows.length };
}

/** Today's lessons for a teacher, in time order (empty on days without a timetable). */
export async function teacherDay(tx: Tx, schoolId: string, sessionId: string, staffId: string, day: number) {
  const { plan } = await teacherWeek(tx, schoolId, sessionId, staffId);
  return plan.find((p) => p.day === day)?.periods ?? [];
}

/** Lessons a week per teacher, for the admin's teacher list. */
export async function teacherLoads(tx: Tx, schoolId: string, sessionId: string) {
  const [list, counts] = await Promise.all([
    teacherOptions(tx, schoolId),
    tx
      .select({ staffId: timetableSlots.staffId, n: sql<number>`count(*)::int`, sections: sql<number>`count(distinct ${timetableSlots.sectionId})::int` })
      .from(timetableSlots)
      .where(and(eq(timetableSlots.schoolId, schoolId), eq(timetableSlots.sessionId, sessionId), sql`${timetableSlots.staffId} IS NOT NULL`))
      .groupBy(timetableSlots.staffId),
  ]);
  const by = new Map(counts.map((c) => [c.staffId!, c]));
  return list.map((t) => ({ ...t, lessons: by.get(t.id)?.n ?? 0, sections: by.get(t.id)?.sections ?? 0 }));
}
