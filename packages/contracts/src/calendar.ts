import { z } from "zod";
import { IsoDate } from "./common";
import { Hhmm } from "./timetable";

// ---------------------------------------------------------------------------
// The academic calendar (the design's "Academic calendar"): one calendar per
// school and year with its holidays, events, parent-teacher meetings, exam
// papers (from published date sheets) and class tests (per section). The
// admin adds events and meetings; teachers and families see it by month and
// as a list of what is coming up.
// ---------------------------------------------------------------------------

/** What the school adds by hand: an event (sports day, an assembly) or a parent-teacher meeting. */
export const EventKind = z.enum(["event", "ptm"]);
export type EventKind = z.infer<typeof EventKind>;

/** Everything a calendar day can hold. */
export const CalendarKind = z.enum(["holiday", "event", "ptm", "exam", "test"]);
export type CalendarKind = z.infer<typeof CalendarKind>;
export const CALENDAR_KIND_LABEL: Record<CalendarKind, string> = {
  holiday: "Holiday",
  event: "Event",
  ptm: "Parent-teacher meeting",
  exam: "Exam",
  test: "Class test",
};

/** Who an event is for: everyone, some classes (their families and teachers), or staff alone. */
export const EventAudience = z.enum(["school", "classes", "staff"]);
export type EventAudience = z.infer<typeof EventAudience>;
export const EVENT_AUDIENCE_LABEL: Record<EventAudience, string> = { school: "Whole school", classes: "Some classes", staff: "Staff only" };

/** Names the school often gives, offered as one tap in the forms. */
export const EVENT_NAMES: Record<EventKind, string[]> = {
  event: ["Annual sports day", "Annual day", "Science exhibition", "Field trip", "Assembly", "Staff meeting"],
  ptm: ["Parent-teacher meeting"],
};

const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** A new or changed event. */
export const CalendarEventBody = z
  .object({
    kind: EventKind,
    title: z.string().trim().min(2, "Name it, e.g. Annual sports day.").max(80, "Keep the name under 80 characters."),
    startsOn: IsoDate,
    endsOn: IsoDate,
    /** a time of day, or neither for an all-day event */
    startsAt: z.preprocess(blankToNull, Hhmm.nullable()).default(null),
    endsAt: z.preprocess(blankToNull, Hhmm.nullable()).default(null),
    place: z.preprocess(blankToNull, z.string().trim().max(80, "Keep the place under 80 characters.").nullable()).default(null),
    details: z.preprocess(blankToNull, z.string().trim().max(600, "Keep the details under 600 characters.").nullable()).default(null),
    audience: EventAudience.default("school"),
    classIds: z.array(z.uuid()).max(40).default([]),
    /** tell the people it is for now: its families (and staff, for a staff event) */
    notify: z.boolean().default(false),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Ends before it starts." })
  .refine((v) => dayNo(v.endsOn) - dayNo(v.startsOn) <= 30, { path: ["endsOn"], message: "An event lasts at most 31 days." })
  .refine((v) => !v.endsAt || v.startsAt, { path: ["startsAt"], message: "Add the time it starts." })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { path: ["endsAt"], message: "Ends before it starts." })
  .refine((v) => v.audience !== "classes" || v.classIds.length > 0, { path: ["classIds"], message: "Pick at least one class." })
  .refine((v) => v.kind !== "ptm" || v.audience !== "staff", {
    path: ["audience"],
    message: "A parent-teacher meeting is for families: pick the whole school or some classes.",
  });
export type CalendarEventBody = z.input<typeof CalendarEventBody>;

/** Removing an event: whether to tell the people it was for that it is off. */
export const RemoveEventQuery = z.object({ notify: z.stringbool().default(false) });

/** One thing on a calendar day (or days). */
export const CalendarItem = z.object({
  /** unique in a response: kind, id and, for an exam, its day */
  key: z.string(),
  kind: CalendarKind,
  /** the event, holiday or test; for an exam, the exam (its papers that day are grouped) */
  id: z.uuid(),
  title: z.string(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  startsAt: Hhmm.nullable(),
  endsAt: Hhmm.nullable(),
  place: z.string().nullable(),
  /** an event's details, a test's syllabus, an exam day's papers by class */
  details: z.string().nullable(),
  /** for events: who it is for */
  audience: EventAudience.nullable(),
  classIds: z.array(z.uuid()),
  /** "Whole school", "Staff only", "6, 7", "6 A" */
  appliesTo: z.string(),
  /** for a class test: its subject's teacher sets it; for an event: who added it */
  by: z.string().nullable(),
  /** whether this person can change it here (events and holidays) */
  editable: z.boolean(),
});
export type CalendarItem = z.infer<typeof CalendarItem>;

/** An event as saved, and how many people were told. */
export const SavedEvent = z.object({ item: CalendarItem, told: z.number().int() });
export type SavedEvent = z.infer<typeof SavedEvent>;

export const RemovedEvent = z.object({ id: z.uuid(), told: z.number().int() });
export type RemovedEvent = z.infer<typeof RemovedEvent>;

const range = (v: { from: string; to: string }) => v.to >= v.from && dayNo(v.to) - dayNo(v.from) <= 92;
const rangeMessage = { path: ["to"], message: "Pick up to three months, the end after the start." };

/** A stretch of the calendar (a month grid is six weeks). */
export const CalendarQuery = z
  .object({
    from: IsoDate,
    to: IsoDate,
    /** one class's calendar, as its families see it */
    classId: z.uuid().optional(),
  })
  .refine(range, rangeMessage);
export type CalendarQuery = z.input<typeof CalendarQuery>;

export const CalendarView = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  session: z.object({ id: z.uuid(), name: z.string(), startsOn: IsoDate, endsOn: IsoDate }),
  /** "all": the whole school; "mine": a teacher's own classes and the school's events */
  scope: z.enum(["all", "mine"]),
  /** the classes to filter by (a teacher's own, for "mine") */
  classes: z.array(z.object({ id: z.uuid(), name: z.string() })),
  items: z.array(CalendarItem),
  can: z.object({ events: z.boolean(), holidays: z.boolean() }),
});
export type CalendarView = z.infer<typeof CalendarView>;

/** The whole academic year as Excel, for the school or one class. */
export const CalendarExportQuery = z.object({ classId: z.uuid().optional() });
export type CalendarExportQuery = z.input<typeof CalendarExportQuery>;

/** A child's calendar: their class's holidays, exams and tests, and the school's events for families. */
export const MyCalendarQuery = z
  .object({
    studentId: z.uuid().optional(),
    from: IsoDate,
    to: IsoDate,
  })
  .refine(range, rangeMessage);
export type MyCalendarQuery = z.input<typeof MyCalendarQuery>;

export const MyCalendar = z.object({
  from: IsoDate,
  to: IsoDate,
  today: IsoDate,
  student: z.object({ id: z.uuid(), name: z.string(), section: z.string().nullable() }),
  items: z.array(CalendarItem),
});
export type MyCalendar = z.infer<typeof MyCalendar>;

/** "Sat, 9 Jan", "Fri, 22 Jan to Sat, 23 Jan" (dates as YYYY-MM-DD, in the school's own days). */
export function dayRange(from: string, to: string) {
  const fmt = (d: string) =>
    new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return from === to ? fmt(from) : `${fmt(from)} to ${fmt(to)}`;
}

/** The days an item covers within a stretch, oldest first. */
export function itemDays(item: { startsOn: string; endsOn: string }, from: string, to: string) {
  const out: string[] = [];
  const start = item.startsOn > from ? item.startsOn : from;
  const end = item.endsOn < to ? item.endsOn : to;
  for (let n = dayNo(start); n <= dayNo(end); n++) out.push(new Date(n * 86_400_000).toISOString().slice(0, 10));
  return out;
}
