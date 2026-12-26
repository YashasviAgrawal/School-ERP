import { z } from "zod";
import { CalendarKind } from "./calendar";
import { IsoDate, IsoDateTime } from "./common";
import { ReceiptRow } from "./fees";
import { RequestKind } from "./requests";

// The principal's first screen (docs/simple-panel.md): how the school is
// today, in one call. Each block is null for someone whose role doesn't open
// the page behind it, so the screen shows only what that person may see.

/** Today at the school: a school day, a holiday for everyone, or a day off. */
export const DashboardDay = z.object({
  kind: z.enum(["school", "holiday", "off", "outside"]),
  /** the holiday's name, "Sunday is not a school day", or null on a school day */
  reason: z.string().nullable(),
});
export type DashboardDay = z.infer<typeof DashboardDay>;

export const DashboardAttendance = z.object({
  /** present (late counts) of the students in the registers marked so far; null before any is marked */
  percent: z.number().nullable(),
  present: z.number().int(),
  absent: z.number().int(),
  late: z.number().int(),
  leave: z.number().int(),
  /** registers that can be marked today, and how many are */
  sections: z.number().int(),
  marked: z.number().int(),
  /** sections whose register is still to be marked, first few */
  waiting: z.array(z.object({ id: z.uuid(), label: z.string(), classTeacher: z.string().nullable() })),
  /** the last school days up to today, oldest first: attendance each day (null: no register marked) */
  week: z.array(z.object({ date: IsoDate, percent: z.number().nullable() })),
});
export type DashboardAttendance = z.infer<typeof DashboardAttendance>;

export const DashboardFees = z.object({
  /** rupees received today and this month (cancelled receipts left out) */
  today: z.number().int(),
  receiptsToday: z.number().int(),
  month: z.number().int(),
  /** of which online this month */
  onlineMonth: z.number().int(),
  /** the last school days up to today, oldest first: rupees received each day */
  days: z.array(z.object({ date: IsoDate, amount: z.number().int() })),
  /** the latest receipts, newest first */
  latest: z.array(ReceiptRow),
});
export type DashboardFees = z.infer<typeof DashboardFees>;

/** Fees still to come in, for those who see fee recovery (null for anyone else). */
export const DashboardRecovery = z.object({
  /** this month, "January": what falls due in it and what has come in during it */
  month: z.string(),
  monthDue: z.number().int(),
  monthCollected: z.number().int(),
  /** the year so far: what fell due up to today and what came in against it */
  expected: z.number().int(),
  collected: z.number().int(),
  /** what fell due up to today and is not paid yet, and how many families are overdue */
  outstanding: z.number().int(),
  defaulters: z.number().int(),
});
export type DashboardRecovery = z.infer<typeof DashboardRecovery>;

export const DashboardStudents = z.object({
  /** studying this year */
  total: z.number().int(),
  /** admitted this month */
  newThisMonth: z.number().int(),
  classes: z.number().int(),
  sections: z.number().int(),
});
export type DashboardStudents = z.infer<typeof DashboardStudents>;

export const DashboardStaff = z.object({
  /** everyone on the staff who can sign in (office staff included) */
  total: z.number().int(),
  /** those with a teacher's role or a class or subject to teach */
  teachers: z.number().int(),
  /** marked away today (null: this person can't see cover) */
  away: z.array(z.object({ name: z.string(), covered: z.number().int(), periods: z.number().int() })).nullable(),
});
export type DashboardStaff = z.infer<typeof DashboardStaff>;

export const DashboardRequests = z.object({
  open: z.number().int(),
  overdue: z.number().int(),
  /** the oldest open requests first */
  latest: z.array(
    z.object({
      id: z.uuid(),
      kind: RequestKind,
      student: z.string(),
      section: z.string(),
      raisedBy: z.string(),
      raisedAt: IsoDateTime,
      details: z.string(),
    }),
  ),
});
export type DashboardRequests = z.infer<typeof DashboardRequests>;

export const DashboardNotices = z.object({
  /** waiting to go out at a set time */
  scheduled: z.number().int(),
  drafts: z.number().int(),
  latest: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      urgent: z.boolean(),
      audience: z.string(),
      sentAt: z.string().nullable(),
      read: z.number().int(),
      total: z.number().int(),
    }),
  ),
});
export type DashboardNotices = z.infer<typeof DashboardNotices>;

export const DashboardEvent = z.object({
  key: z.string(),
  kind: CalendarKind,
  title: z.string(),
  startsOn: IsoDate,
  endsOn: IsoDate,
  appliesTo: z.string(),
});
export type DashboardEvent = z.infer<typeof DashboardEvent>;

export const DashboardView = z.object({
  today: IsoDate,
  day: DashboardDay,
  session: z.object({ id: z.uuid(), name: z.string() }),
  attendance: DashboardAttendance.nullable(),
  fees: DashboardFees.nullable(),
  recovery: DashboardRecovery.nullable(),
  students: DashboardStudents.nullable(),
  staff: DashboardStaff.nullable(),
  requests: DashboardRequests.nullable(),
  notices: DashboardNotices.nullable(),
  /** holidays, events, meetings, exams and tests in the next three weeks */
  comingUp: z.array(DashboardEvent).nullable(),
});
export type DashboardView = z.infer<typeof DashboardView>;
