import { and, asc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { emit } from "@/server/core/events/emit";
import { notify } from "@/server/core/notifications";
import { getSettings, type SchoolSettings } from "@/server/core/settings";
import { academicSessions, classes, enrollments, sections } from "@/server/core/academics/schema";
import { ensureWritable, record, type AcademicActor } from "@/server/core/academics/common";
import { guardianLinks, staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { addDays, eachDay, fmtDate, weekday } from "@/lib/dates";
import { calendarEvents, CALENDAR_TYPES, type CalendarType } from "./schema";

export { CALENDAR_TYPES, type CalendarType };

export const TYPE_LABEL: Record<CalendarType, string> = { holiday: "Holiday", event: "Event", ptm: "PTM", exam: "Exam", test: "Class test" };

/* ------------------------------------------------------------ working days */

export type WeeklyOff = SchoolSettings["calendar.weeklyOff"];

/** Sunday always; Saturdays too, or only the 2nd and 4th, by school setting. */
export function isWeeklyOff(date: string, rule: WeeklyOff) {
  const wd = weekday(date);
  if (wd === 0) return true;
  if (wd !== 6) return false;
  if (rule === "sun_sat") return true;
  if (rule === "sun_2_4_sat") {
    const nth = Math.ceil(Number(date.slice(8, 10)) / 7);
    return nth === 2 || nth === 4;
  }
  return false;
}

/** Holidays that apply to a section (or to the whole school when sectionId is null), by date. */
export async function holidaysBetween(tx: Tx, schoolId: string, from: string, to: string, sectionId: string | null = null) {
  const rows = await tx
    .select({ title: calendarEvents.title, startDate: calendarEvents.startDate, endDate: calendarEvents.endDate, sectionIds: calendarEvents.sectionIds })
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.schoolId, schoolId),
        eq(calendarEvents.type, "holiday"),
        lte(calendarEvents.startDate, to),
        gte(calendarEvents.endDate, from),
        sectionId ? or(isNull(calendarEvents.sectionIds), sql`${sectionId}::uuid = ANY(${calendarEvents.sectionIds})`) : isNull(calendarEvents.sectionIds),
      ),
    );
  const out = new Map<string, string>();
  for (const r of rows) for (const d of eachDay(r.startDate < from ? from : r.startDate, r.endDate > to ? to : r.endDate)) out.set(d, r.title);
  return out;
}

export type DayKind = "working" | "holiday" | "weekly_off" | "outside_session";
export type DayInfo = { date: string; kind: DayKind; title?: string };

/**
 * What kind of day each date is for a section: a working day, a holiday (with its name),
 * the weekly off, or outside the session. Attendance can be marked on working days only.
 */
export async function dayKinds(
  tx: Tx,
  schoolId: string,
  from: string,
  to: string,
  opts: { sectionId?: string | null; session?: { startDate: string; endDate: string } | null; settings?: SchoolSettings } = {},
): Promise<Map<string, DayInfo>> {
  const settings = opts.settings ?? (await getSettings(tx, schoolId));
  const holidays = await holidaysBetween(tx, schoolId, from, to, opts.sectionId ?? null);
  const out = new Map<string, DayInfo>();
  for (const date of eachDay(from, to)) {
    if (opts.session && (date < opts.session.startDate || date > opts.session.endDate)) out.set(date, { date, kind: "outside_session" });
    else if (holidays.has(date)) out.set(date, { date, kind: "holiday", title: holidays.get(date) });
    else if (isWeeklyOff(date, settings["calendar.weeklyOff"])) out.set(date, { date, kind: "weekly_off", title: weekday(date) === 0 ? "Sunday" : "Saturday" });
    else out.set(date, { date, kind: "working" });
  }
  return out;
}

export async function dayInfo(tx: Tx, schoolId: string, date: string, sectionId: string | null, session?: { startDate: string; endDate: string } | null) {
  return (await dayKinds(tx, schoolId, date, date, { sectionId, session })).get(date)!;
}

/** The session whose dates include this day (falls back to none). */
export async function sessionOn(tx: Tx, schoolId: string, date: string) {
  const [s] = await tx
    .select()
    .from(academicSessions)
    .where(and(eq(academicSessions.schoolId, schoolId), lte(academicSessions.startDate, date), gte(academicSessions.endDate, date)));
  return s ?? null;
}

/* ------------------------------------------------------------------ reading */

export type CalendarItem = {
  id: string;
  type: CalendarType;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  sectionIds: string[] | null;
  /** "Classes 6-A, 6-B" or "Whole school" */
  audienceLabel: string;
  source: "manual" | "test" | "exam";
  editable: boolean;
};

/**
 * Items overlapping [from, to]. `sections`: "all" (the office), or only what these sections
 * see — whole-school items plus items for any of them (a teacher's classes, a parent's child).
 */
export async function listEvents(
  tx: Tx,
  schoolId: string,
  sessionId: string,
  opts: { from: string; to: string; sections: "all" | string[]; types?: CalendarType[] },
): Promise<CalendarItem[]> {
  const sectionFilter =
    opts.sections === "all"
      ? undefined
      : opts.sections.length
        ? or(isNull(calendarEvents.sectionIds), sql`${calendarEvents.sectionIds} && ARRAY[${sql.join(opts.sections.map((s) => sql`${s}`), sql`, `)}]::uuid[]`)
        : isNull(calendarEvents.sectionIds);
  const rows = await tx
    .select()
    .from(calendarEvents)
    .where(
      and(
        eq(calendarEvents.schoolId, schoolId),
        eq(calendarEvents.sessionId, sessionId),
        lte(calendarEvents.startDate, opts.to),
        gte(calendarEvents.endDate, opts.from),
        opts.types?.length ? inArray(calendarEvents.type, opts.types) : undefined,
        sectionFilter,
      ),
    )
    .orderBy(asc(calendarEvents.startDate), sql`${calendarEvents.startTime} NULLS FIRST`, asc(calendarEvents.title));
  const labels = await sectionLabels(tx, schoolId, [...new Set(rows.flatMap((r) => r.sectionIds ?? []))]);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    description: r.description,
    startDate: r.startDate,
    endDate: r.endDate,
    startTime: r.startTime,
    endTime: r.endTime,
    sectionIds: r.sectionIds,
    audienceLabel: r.sectionIds?.length ? audienceText(r.sectionIds.map((id) => labels.get(id)).filter((x): x is string => !!x)) : "Whole school",
    source: r.source,
    editable: r.source === "manual",
  }));
}

async function sectionLabels(tx: Tx, schoolId: string, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), inArray(sections.id, ids)));
  return new Map(rows.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).map((r) => [r.id, `${r.short}-${r.name}`]));
}

/** "6-A, 6-B, 7-A" — or "Classes 6–8 (6 sections)" when long. */
function audienceText(labels: string[]) {
  if (labels.length <= 4) return labels.join(", ");
  return `${labels.slice(0, 3).join(", ")} +${labels.length - 3} more`;
}

/** Holidays, PTMs, tests and exams in the next `days` days, for the home screens. */
export async function upcoming(tx: Tx, schoolId: string, sessionId: string, today: string, sections: "all" | string[], days = 21, limit = 5) {
  const items = await listEvents(tx, schoolId, sessionId, { from: today, to: addDays(today, days), sections });
  return items.slice(0, limit);
}

/* ------------------------------------------------------------------ writing */

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 10:30")
  .nullish()
  .transform((v) => v || null);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

export const eventInput = z
  .object({
    type: z.enum(["holiday", "event", "ptm"], { message: "Choose what kind of day this is" }),
    title: z.string().trim().min(2, "Give it a name").max(120),
    description: z
      .string()
      .trim()
      .max(1000)
      .nullish()
      .transform((v) => v || null),
    startDate: isoDate,
    endDate: isoDate.nullish(),
    startTime: time,
    endTime: time,
    /** empty / null = whole school */
    sectionIds: z.array(z.string().uuid()).nullish(),
    /** tell families and staff now (push + inbox) */
    notify: z.boolean().optional(),
  })
  .transform((v) => ({ ...v, endDate: v.endDate || v.startDate, sectionIds: v.sectionIds?.length ? [...new Set(v.sectionIds)] : null }))
  .refine((v) => v.endDate >= v.startDate, { message: "The end date is before the start date", path: ["endDate"] })
  .refine((v) => !v.startTime || !v.endTime || v.endTime > v.startTime, { message: "The end time is before the start time", path: ["endTime"] });
export type EventInput = z.input<typeof eventInput>;

async function sessionForRange(tx: Tx, schoolId: string, startDate: string, endDate: string) {
  const s = await sessionOn(tx, schoolId, startDate);
  if (!s) throw Errors.validation(`${fmtDate(startDate)} is outside every academic session. Add the session first.`);
  if (endDate > s.endDate) throw Errors.validation(`${s.name} ends on ${fmtDate(s.endDate)} — split it across the two sessions.`);
  return s;
}

async function checkSections(tx: Tx, schoolId: string, sessionId: string, ids: string[] | null) {
  if (!ids) return;
  const found = await tx
    .select({ id: sections.id })
    .from(sections)
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId), inArray(sections.id, ids)));
  if (found.length !== ids.length) throw Errors.validation("Some of those classes aren't in this session.");
}

function whenText(e: { startDate: string; endDate: string; startTime: string | null }) {
  const days = e.endDate === e.startDate ? fmtDate(e.startDate, "weekday") : `${fmtDate(e.startDate, "dayMonth")} – ${fmtDate(e.endDate, "dayMonth")}`;
  return e.startTime ? `${days}, ${e.startTime}` : days;
}

/** Families of students in scope plus all active staff (for "Let everyone know"). */
async function audienceFor(tx: Tx, schoolId: string, sessionId: string, sectionIds: string[] | null) {
  const families = await tx
    .selectDistinct({ userId: guardianLinks.userId, studentId: guardianLinks.studentId })
    .from(guardianLinks)
    .innerJoin(enrollments, and(eq(enrollments.studentId, guardianLinks.studentId), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")))
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.active, true), sectionIds ? inArray(enrollments.sectionId, sectionIds) : undefined));
  const team = await tx
    .select({ userId: staff.userId })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(staff.schoolId, schoolId), eq(staff.status, "active"), isNull(staff.deletedAt)));
  return { families, team };
}

async function announce(tx: Tx, schoolId: string, sessionId: string, e: typeof calendarEvents.$inferSelect, verb: "added" | "changed") {
  const { families, team } = await audienceFor(tx, schoolId, sessionId, e.sectionIds);
  const title =
    e.type === "holiday" ? `School closed: ${e.title}` : e.type === "ptm" ? `Parent-teacher meeting: ${e.title}` : verb === "changed" ? `Updated: ${e.title}` : e.title;
  const body = `${whenText(e)}${e.description ? ` — ${e.description}` : ""}`;
  const tone = e.type === "holiday" ? "info" : e.type === "ptm" ? "warning" : "info";
  await notify(tx, schoolId, families, { audience: "family", type: `calendar.${e.type}`, title, body, tone, link: "/family/calendar" });
  await notify(tx, schoolId, team, { audience: "teacher", type: `calendar.${e.type}`, title, body, tone, link: "/teacher/calendar" });
  return families.length + team.length;
}

export async function createEvent(tx: Tx, actor: AcademicActor, raw: EventInput) {
  const v = parseInput(eventInput, raw);
  const session = await sessionForRange(tx, actor.schoolId, v.startDate, v.endDate);
  await ensureWritable(tx, actor, session.id);
  await checkSections(tx, actor.schoolId, session.id, v.sectionIds);
  const [row] = await tx
    .insert(calendarEvents)
    .values({
      schoolId: actor.schoolId,
      sessionId: session.id,
      type: v.type,
      title: v.title,
      description: v.description,
      startDate: v.startDate,
      endDate: v.endDate,
      startTime: v.startTime,
      endTime: v.endTime,
      sectionIds: v.sectionIds,
      createdBy: actor.userId,
    })
    .returning();
  if (row.type === "holiday") await emit(tx, actor.schoolId, "HolidayAdded", { eventId: row.id, startDate: row.startDate, endDate: row.endDate });
  const told = v.notify ? await announce(tx, actor.schoolId, session.id, row, "added") : 0;
  await record(tx, actor, "calendar.added", `Added ${TYPE_LABEL[row.type].toLowerCase()} “${row.title}” (${whenText(row)})`, {
    entity: "calendar_event",
    entityId: row.id,
    after: { type: row.type, title: row.title, startDate: row.startDate, endDate: row.endDate, sections: row.sectionIds?.length ?? "all" },
    closed: session.status === "closed",
  });
  return { id: row.id, told };
}

async function getEditable(tx: Tx, schoolId: string, id: string) {
  const [row] = await tx.select().from(calendarEvents).where(and(eq(calendarEvents.schoolId, schoolId), eq(calendarEvents.id, id)));
  if (!row) throw Errors.notFound("Calendar item");
  if (row.source !== "manual")
    throw Errors.validation(row.source === "test" ? "Class tests are changed by their teacher in Tests." : "Exam papers are changed in the exam's date sheet.");
  return row;
}

export async function updateEvent(tx: Tx, actor: AcademicActor, id: string, raw: EventInput) {
  const before = await getEditable(tx, actor.schoolId, id);
  const v = parseInput(eventInput, raw);
  const session = await sessionForRange(tx, actor.schoolId, v.startDate, v.endDate);
  await ensureWritable(tx, actor, before.sessionId);
  await ensureWritable(tx, actor, session.id);
  await checkSections(tx, actor.schoolId, session.id, v.sectionIds);
  const [row] = await tx
    .update(calendarEvents)
    .set({
      sessionId: session.id,
      type: v.type,
      title: v.title,
      description: v.description,
      startDate: v.startDate,
      endDate: v.endDate,
      startTime: v.startTime,
      endTime: v.endTime,
      sectionIds: v.sectionIds,
    })
    .where(eq(calendarEvents.id, id))
    .returning();
  const newlyBlocked = row.type === "holiday" && (before.type !== "holiday" || row.startDate < before.startDate || row.endDate > before.endDate);
  if (newlyBlocked) await emit(tx, actor.schoolId, "HolidayAdded", { eventId: row.id, startDate: row.startDate, endDate: row.endDate });
  const told = v.notify ? await announce(tx, actor.schoolId, session.id, row, "changed") : 0;
  await record(tx, actor, "calendar.updated", `Changed “${row.title}” (${whenText(row)})`, {
    entity: "calendar_event",
    entityId: row.id,
    before: { type: before.type, title: before.title, startDate: before.startDate, endDate: before.endDate },
    after: { type: row.type, title: row.title, startDate: row.startDate, endDate: row.endDate },
    closed: session.status === "closed",
  });
  return { id: row.id, told };
}

export async function deleteEvent(tx: Tx, actor: AcademicActor, id: string) {
  const row = await getEditable(tx, actor.schoolId, id);
  const session = await ensureWritable(tx, actor, row.sessionId);
  await tx.delete(calendarEvents).where(eq(calendarEvents.id, id));
  await record(tx, actor, "calendar.removed", `Removed ${TYPE_LABEL[row.type].toLowerCase()} “${row.title}” (${whenText(row)})`, {
    entity: "calendar_event",
    entityId: row.id,
    before: { type: row.type, title: row.title, startDate: row.startDate, endDate: row.endDate },
    closed: session.status === "closed",
  });
}

/**
 * Tests and Exams place their items here (and keep them in step) through their events,
 * so the calendar never reads their tables.
 */
export async function placeSourcedItem(
  tx: Tx,
  schoolId: string,
  item: { source: "test" | "exam"; sourceId: string; type: "test" | "exam"; title: string; date: string; startTime?: string | null; endTime?: string | null; sectionIds: string[] | null; description?: string | null },
) {
  const session = await sessionOn(tx, schoolId, item.date);
  if (!session) return null;
  const values = {
    schoolId,
    sessionId: session.id,
    type: item.type,
    title: item.title,
    description: item.description ?? null,
    startDate: item.date,
    endDate: item.date,
    startTime: item.startTime ?? null,
    endTime: item.endTime ?? null,
    sectionIds: item.sectionIds,
    source: item.source,
    sourceId: item.sourceId,
  };
  const [existing] = await tx
    .select({ id: calendarEvents.id })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.schoolId, schoolId), eq(calendarEvents.source, item.source), eq(calendarEvents.sourceId, item.sourceId)));
  if (existing) {
    await tx.update(calendarEvents).set(values).where(eq(calendarEvents.id, existing.id));
    return existing.id;
  }
  const [row] = await tx.insert(calendarEvents).values(values).returning({ id: calendarEvents.id });
  return row.id;
}

export async function removeSourcedItem(tx: Tx, schoolId: string, source: "test" | "exam", sourceId: string) {
  await tx.delete(calendarEvents).where(and(eq(calendarEvents.schoolId, schoolId), eq(calendarEvents.source, source), eq(calendarEvents.sourceId, sourceId)));
}

/** Counts for the calendar header: holidays and working days left in the session. */
export async function sessionDayCounts(tx: Tx, schoolId: string, session: { id: string; startDate: string; endDate: string }, today: string) {
  const kinds = await dayKinds(tx, schoolId, session.startDate, session.endDate, { session });
  let working = 0;
  let workingLeft = 0;
  let holidays = 0;
  for (const d of kinds.values()) {
    if (d.kind === "working") {
      working++;
      if (d.date >= today) workingLeft++;
    } else if (d.kind === "holiday") holidays++;
  }
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(calendarEvents)
    .where(and(eq(calendarEvents.schoolId, schoolId), eq(calendarEvents.sessionId, session.id), ne(calendarEvents.type, "holiday")));
  return { working, workingLeft, holidayDays: holidays, otherItems: n };
}
