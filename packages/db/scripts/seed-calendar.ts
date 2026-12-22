import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * The academic calendar's own entries for St. Anthony's, around the day the
 * seed runs (school days skip Sundays and the school's holidays):
 *
 *   Annual day               20 school days ago, evening, whole school
 *   Inter-house quiz finals  2 school days on, Classes 6 to 8
 *   Staff meeting            5 school days on, after school, staff only
 *   Parent-teacher meeting   8 school days on, morning, Classes 6 to 8
 *   Annual sports day        18 school days on, all day, whole school
 *   Science exhibition       30 school days on, two days, Classes 6 to 8
 *
 * Added by the school admin, Anita Sharma. A school that already has
 * calendar events is left as it is.
 */

const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const min = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

type Entry = {
  kind: "event" | "ptm";
  title: string;
  /** school days from today (negative: before) */
  on: number;
  /** how many days it lasts */
  days?: number;
  time?: [string, string];
  place?: string;
  details?: string;
  audience: "school" | "classes" | "staff";
  classes?: string[];
};

const MIDDLE = ["Class 6", "Class 7", "Class 8"];
const ENTRIES: Entry[] = [
  {
    kind: "event",
    title: "Annual day",
    on: -20,
    time: ["17:00", "20:00"],
    place: "the school auditorium",
    details: "Thank you to every family who came.",
    audience: "school",
  },
  {
    kind: "event",
    title: "Inter-house quiz finals",
    on: 2,
    time: ["10:00", "11:30"],
    place: "the main hall",
    details: "Two finalists from each house in Classes 6 to 8. The rest of the classes watch from the hall.",
    audience: "classes",
    classes: MIDDLE,
  },
  {
    kind: "event",
    title: "Staff meeting",
    on: 5,
    time: ["14:30", "15:30"],
    place: "the staff room",
    details: "Planning the final term: the syllabus left, the pre-board timetable and the annual sports day.",
    audience: "staff",
  },
  {
    kind: "ptm",
    title: "Parent-teacher meeting",
    on: 8,
    time: ["09:00", "12:30"],
    place: "Each class's own room",
    details: "Meet the class teacher and the subject teachers, and see your child's half-yearly answer sheets.",
    audience: "classes",
    classes: MIDDLE,
  },
  {
    kind: "event",
    title: "Annual sports day",
    on: 18,
    place: "the school ground",
    details: "Children come in their house T-shirts. Parents are welcome from 9 am.",
    audience: "school",
  },
  {
    kind: "event",
    title: "Science exhibition",
    on: 30,
    days: 2,
    time: ["10:00", "13:00"],
    place: "the science block",
    details: "Projects by Classes 6 to 8. Families can visit on both days.",
    audience: "classes",
    classes: MIDDLE,
  },
];

export async function seedCalendar() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(schoolId, async (tx) => {
      if (await tx.calendarEvent.count({ where: { schoolId } })) return null;
      const year = await ensureCurrentSession(tx, schoolId);
      const today = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
      const holidays = (await tx.holiday.findMany({ where: { schoolId, sessionId: year.id, classIds: { isEmpty: true } } })).map((h) => ({
        from: h.startsOn.toISOString().slice(0, 10),
        to: h.endsOn.toISOString().slice(0, 10),
      }));
      const open = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 && !holidays.some((h) => h.from <= d && d <= h.to);
      /** The nth school day after (n > 0) or before (n < 0) today. */
      const schoolDay = (n: number) => {
        let d = today;
        for (let k = 0; k < Math.abs(n);) if (open((d = addDays(d, Math.sign(n))))) k++;
        return d;
      };
      const startsOn = year.startsOn.toISOString().slice(0, 10);
      const endsOn = year.endsOn.toISOString().slice(0, 10);
      const classes = await tx.schoolClass.findMany({ where: { schoolId, sessionId: year.id }, select: { id: true, name: true } });
      const idOf = new Map(classes.map((k) => [k.name, k.id]));
      const admin = await tx.membership.findFirst({
        where: { schoolId, user: { email: "admin@stanthony.test" } },
        select: { id: true, user: { select: { name: true } } },
      });

      const rows = ENTRIES.flatMap((e) => {
        const from = schoolDay(e.on);
        const to = addDays(from, (e.days ?? 1) - 1);
        if (from < startsOn || to > endsOn) return [];
        const classIds = (e.classes ?? []).map((k) => idOf.get(k)).filter((x): x is string => Boolean(x));
        if (e.audience === "classes" && !classIds.length) return [];
        return [
          {
            schoolId,
            sessionId: year.id,
            kind: e.kind,
            title: e.title,
            startsOn: day(from),
            endsOn: day(to),
            startMin: e.time ? min(e.time[0]) : null,
            endMin: e.time ? min(e.time[1]) : null,
            place: e.place ?? null,
            details: e.details ?? null,
            audience: e.audience,
            classIds: e.audience === "classes" ? classIds : [],
            createdBy: admin?.id ?? null,
            createdByName: admin?.user.name ?? null,
          },
        ];
      });
      await tx.calendarEvent.createMany({ data: rows });
      return rows.map((r) => `${r.title} (${r.startsOn.toISOString().slice(0, 10)})`);
    });
    console.log(made === null ? "STANTHONY: calendar events already there, left as they are" : `STANTHONY: ${made.length} calendar events: ${made.join(", ")}`);
  } finally {
    await db.disconnect();
  }
}
