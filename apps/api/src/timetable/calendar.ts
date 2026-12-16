import { DAY_NAMES, DEFAULT_DAYS, type BellRow, type DayState, dayOfWeek, todayIn, toHhmm } from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import { isoDay } from "../common/school-ctx";
import type { Tx } from "../db/db.module";

export type Wing = {
  id: string;
  name: string;
  days: number[];
  rows: BellRow[];
  /** period number → minutes after midnight */
  times: Map<number, { start: number; end: number }>;
  classIds: string[];
};

export type Session = { id: string; name: string; startsOn: Date; endsOn: Date; status: string };

/** Load a year's wings in the order the school made them. */
export async function loadWings(tx: Tx, schoolId: string, sessionId: string): Promise<Wing[]> {
  const rows = await tx.bellSchedule.findMany({
    where: { schoolId, sessionId },
    orderBy: { createdAt: "asc" },
    include: { periods: { orderBy: { position: "asc" } }, classes: { select: { id: true } } },
  });
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    days: [...w.days].sort((a, b) => a - b),
    rows: w.periods.map((p) => ({
      kind: p.kind as BellRow["kind"],
      periodNo: p.periodNo,
      label: p.label,
      starts: toHhmm(p.startMin),
      ends: toHhmm(p.endMin),
    })),
    times: new Map(w.periods.filter((p) => p.periodNo !== null).map((p) => [p.periodNo!, { start: p.startMin, end: p.endMin }])),
    classIds: w.classes.map((k) => k.id),
  }));
}

type HolidayRow = { title: string; startsOn: string; endsOn: string; classIds: string[] };

/**
 * A school's year as attendance and timetables see it: which wing each
 * class follows (a class in none follows the first), its school days, the
 * holidays, and today where the school is.
 */
export class SchoolCalendar {
  constructor(
    readonly session: Session,
    readonly wings: Wing[],
    readonly holidays: HolidayRow[],
    readonly today: string,
  ) {}

  get startsOn() {
    return isoDay(this.session.startsOn)!;
  }
  get endsOn() {
    return isoDay(this.session.endsOn)!;
  }

  wingOf(classId: string): Wing | null {
    return this.wings.find((w) => w.classIds.includes(classId)) ?? this.wings[0] ?? null;
  }

  daysOf(classId: string): number[] {
    return this.wingOf(classId)?.days ?? DEFAULT_DAYS;
  }

  holidayOn(classId: string, date: string): HolidayRow | null {
    return this.holidays.find((h) => h.startsOn <= date && date <= h.endsOn && (!h.classIds.length || h.classIds.includes(classId))) ?? null;
  }

  /** Whether a class's register can be marked on a date, and why not. */
  state(classId: string, date: string): { state: DayState; reason: string | null } {
    if (date < this.startsOn || date > this.endsOn) return { state: "outside", reason: `Outside the ${this.session.name} academic year` };
    const h = this.holidayOn(classId, date);
    if (h) return { state: "holiday", reason: h.title };
    const d = dayOfWeek(date);
    if (!this.daysOf(classId).includes(d)) return { state: "off", reason: `${DAY_NAMES[d - 1]} is not a school day` };
    if (date > this.today) return { state: "future", reason: "This day hasn't come yet" };
    return { state: "open", reason: null };
  }

  /** The open days of a class between two dates (inclusive), oldest first. */
  openDays(classId: string, from: string, to: string): string[] {
    const out: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) if (this.state(classId, d).state === "open") out.push(d);
    return out;
  }
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The current year's calendar (or a given year's), with the school's today. */
export async function loadCalendar(tx: Tx, schoolId: string, session?: Session): Promise<SchoolCalendar> {
  const year = session ?? (await currentSession(tx, schoolId));
  const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const [wings, holidays] = await Promise.all([
    loadWings(tx, schoolId, year.id),
    tx.holiday.findMany({ where: { schoolId, sessionId: year.id }, orderBy: { startsOn: "asc" } }),
  ]);
  return new SchoolCalendar(
    year,
    wings,
    holidays.map((h) => ({ title: h.title, startsOn: isoDay(h.startsOn)!, endsOn: isoDay(h.endsOn)!, classIds: h.classIds })),
    todayIn(school.timezone),
  );
}
