import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { academicSessions, classes, enrollments, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { calendarEvents } from "@/server/core/calendar/schema";
import { isWeeklyOff } from "@/server/core/calendar";
import { outboxEvents } from "@/server/core/events/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import { attendanceDays, attendanceRecords } from "@/server/modules/attendance/schema";
import { diaryEntries } from "@/server/modules/diary/schema";
import { announcementAudiences, announcementReads, announcements } from "@/server/modules/announcements/schema";
import { createTest } from "@/server/modules/assessments/tests";
import { publishDateSheet, saveDateSheet, saveExam, type PaperInput } from "@/server/modules/assessments/exams";
import { publishExamResults, publishTest, saveMarks, submitSheet, type MarkEntry } from "@/server/modules/assessments/marks";
import { assessments } from "@/server/modules/assessments/schema";
import type { MarksActor } from "@/server/modules/assessments/common";
import { addDays, todayISO } from "@/lib/dates";
import { rng } from "./data";
import type { SeededSchool } from "./core";
import type { SeedContext } from "./modules";
import { seedTimetable, TEXTS } from "./timetable";

/**
 * Last school year (2025-26) for the demo families, so the parent app's year picker has
 * something to show: each demo child's class that year, a full year of registers for their
 * sections, the timetable, the Half-yearly and Annual results with class tests, a month of
 * diary, the calendar and a few notices. Nothing here alerts anyone today.
 */

type Item = { type: "holiday" | "event" | "ptm"; title: string; start: string; end?: string; time?: [string, string]; description?: string };
const CALENDAR: Item[] = [
  { type: "holiday", title: "Summer vacation", start: "2025-05-17", end: "2025-06-30", description: "School reopens on Tuesday, 1 July." },
  { type: "holiday", title: "Independence Day", start: "2025-08-15" },
  { type: "holiday", title: "Janmashtami", start: "2025-08-16" },
  { type: "holiday", title: "Gandhi Jayanti and Dussehra", start: "2025-10-02" },
  { type: "ptm", title: "Half-yearly PTM", start: "2025-10-11", time: ["09:00", "12:00"], description: "Collect the Half-yearly report card and meet the class teacher." },
  { type: "holiday", title: "Diwali break", start: "2025-10-20", end: "2025-10-23" },
  { type: "holiday", title: "Guru Nanak Jayanti", start: "2025-11-05" },
  { type: "event", title: "Annual Sports Day", start: "2025-12-13", time: ["08:00", "13:00"] },
  { type: "holiday", title: "Christmas", start: "2025-12-25" },
  { type: "holiday", title: "Winter break", start: "2025-12-29", end: "2026-01-03" },
  { type: "event", title: "Annual Day", start: "2026-01-24", time: ["17:00", "20:00"], description: "Cultural programme in the school auditorium." },
  { type: "holiday", title: "Republic Day", start: "2026-01-26" },
  { type: "holiday", title: "Holi", start: "2026-03-04" },
  { type: "ptm", title: "Result day", start: "2026-03-28", time: ["09:00", "12:00"], description: "Collect the annual report card and meet the class teacher." },
];

const HOLIDAYS = new Set<string>();
for (const c of CALENDAR) if (c.type === "holiday") for (let d = c.start; d <= (c.end ?? c.start); d = addDays(d, 1)) HOLIDAYS.add(d);
const schoolDay = (d: string) => !HOLIDAYS.has(d) && !isWeeklyOff(d, "sun");
/** The next school day on or after a date. */
const nextSchoolDay = (d: string) => {
  while (!schoolDay(d)) d = addDays(d, 1);
  return d;
};

/** Last year's sections by label ("6-B"). */
async function lastYearSections(tx: Tx, school: SeededSchool) {
  const rows = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName, classId: classes.id, order: classes.displayOrder })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(eq(sections.sessionId, school.previousSessionId));
  return new Map(rows.map((r) => [`${r.short}-${r.name}`, { id: r.id, classId: r.classId, classOrder: r.order }]));
}

async function classTeachers(tx: Tx, sessionId: string) {
  const rows = await tx
    .select({ sectionId: teacherAssignments.sectionId, userId: staff.userId })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .where(and(eq(teacherAssignments.sessionId, sessionId), isNull(teacherAssignments.subjectId)));
  return new Map(rows.map((r) => [r.sectionId, r.userId]));
}

async function seedCalendar(tx: Tx, school: SeededSchool, createdBy: string) {
  await tx.insert(calendarEvents).values(
    CALENDAR.map((c) => ({
      schoolId: school.id,
      sessionId: school.previousSessionId,
      type: c.type,
      title: c.title,
      description: c.description ?? null,
      startDate: c.start,
      endDate: c.end ?? c.start,
      startTime: c.time?.[0] ?? null,
      endTime: c.time?.[1] ?? null,
      createdBy,
    })),
  );
}

/** Every school day of the year in these sections, marked by the class teacher. */
async function seedRegisters(tx: Tx, school: SeededSchool, sectionIds: string[], seed: number) {
  const rand = rng(seed);
  const sessionId = school.previousSessionId;
  const ct = await classTeachers(tx, sessionId);
  const roster = await tx
    .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId })
    .from(enrollments)
    .where(and(eq(enrollments.sessionId, sessionId), inArray(enrollments.sectionId, sectionIds)));
  const risk = new Map(roster.map((r) => [r.studentId, rand() < 0.08 ? 0.12 + rand() * 0.1 : 0.01 + rand() * 0.04]));
  const days: (typeof attendanceDays.$inferInsert)[] = [];
  const records: (typeof attendanceRecords.$inferInsert)[] = [];
  for (let date = "2025-04-01"; date <= "2026-03-27"; date = addDays(date, 1)) {
    if (!schoolDay(date)) continue;
    for (const sectionId of sectionIds) {
      const teacher = ct.get(sectionId) ?? null;
      const at = new Date(`${date}T09:${String(5 + Math.floor(rand() * 40)).padStart(2, "0")}:00+05:30`);
      const c = { present: 0, absent: 0, late: 0, leave: 0 };
      for (const k of roster.filter((r) => r.sectionId === sectionId)) {
        const r = rand();
        const p = risk.get(k.studentId)!;
        const status = r < p ? "absent" : r < p + 0.02 ? "late" : r < p + 0.03 ? "leave" : "present";
        c[status]++;
        records.push({ schoolId: school.id, sessionId, sectionId, studentId: k.studentId, date, status, source: "marked", markedBy: teacher, markedAt: at });
      }
      days.push({ schoolId: school.id, sessionId, sectionId, date, ...c, markedBy: teacher, markedAt: at });
    }
  }
  for (let i = 0; i < days.length; i += 1000) await tx.insert(attendanceDays).values(days.slice(i, i + 1000));
  for (let i = 0; i < records.length; i += 2000) await tx.insert(attendanceRecords).values(records.slice(i, i + 2000));
  return records.length;
}

/** The Half-yearly and Annual for these classes, and a few class tests, all published. */
async function seedResults(tx: Tx, school: SeededSchool, classIds: string[], testsIn: { section: string; subject: string; n: number }[], labels: Awaited<ReturnType<typeof lastYearSections>>) {
  const rand = rng(912);
  const schoolId = school.id;
  const sessionId = school.previousSessionId;
  const principal = school.staffByEmp.get("EMP001")!;
  const [p] = await tx.select({ name: users.name }).from(users).where(eq(users.id, principal.userId));
  const office: MarksActor = { schoolId, userId: principal.userId, name: p.name, perms: await loadPermissionSet(tx, schoolId, principal.userId, sessionId), timeZone: "Asia/Kolkata", surface: "admin" };
  const today = todayISO();
  const subs = await tx.select({ id: subjects.id, classId: subjects.classId, name: subjects.name }).from(subjects).where(and(eq(subjects.sessionId, sessionId), inArray(subjects.classId, classIds))).orderBy(asc(subjects.displayOrder));
  const secIds = [...labels.values()].filter((s) => classIds.includes(s.classId)).map((s) => s.id);
  const roster = await tx.select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId }).from(enrollments).where(and(eq(enrollments.sessionId, sessionId), inArray(enrollments.sectionId, secIds)));
  const level = new Map(roster.map((r) => [r.studentId, 0.5 + rand() * 0.45]));
  const marksFor = (sectionId: string, max: number): MarkEntry[] =>
    roster
      .filter((r) => r.sectionId === sectionId)
      .map((r) => {
        const pct = Math.min(1, Math.max(0.15, level.get(r.studentId)! + (rand() - 0.5) * 0.2));
        return { studentId: r.studentId, value: max >= 50 ? Math.round(max * pct) : Math.round(max * pct * 2) / 2, flag: null };
      });

  const papers = (classId: string, start: string, gap: number): PaperInput[] => {
    let d = nextSchoolDay(start);
    return subs
      .filter((s) => s.classId === classId)
      .map((s) => {
        const row: PaperInput = { subjectId: s.id, date: d, startTime: "09:00", endTime: "12:00", maxMarks: 80, passingMarks: 27, syllabus: null };
        d = nextSchoolDay(addDays(d, gap));
        return row;
      });
  };
  for (const [name, weight, start, gap] of [["Half-yearly", 40, "2025-09-15", 1], ["Annual", 60, "2026-03-05", 2]] as const) {
    const { id } = await saveExam(tx, office, { sessionId, name, classIds, weight });
    for (const c of classIds) await saveDateSheet(tx, office, id, c, papers(c, start, gap));
    await publishDateSheet(tx, office, id);
    for (const sh of await tx.select().from(assessments).where(eq(assessments.examId, id))) {
      await saveMarks(tx, office, sh.id, marksFor(sh.sectionId, 80), today);
      await submitSheet(tx, office, sh.id, today);
    }
    await publishExamResults(tx, office, id, secIds);
  }
  for (const t of testsIn) {
    const sec = labels.get(t.section);
    const sub = sec && subs.find((s) => s.classId === sec.classId && s.name === t.subject);
    if (!sec || !sub) continue;
    for (let i = 0; i < t.n; i++) {
      const date = nextSchoolDay(["2025-07-21", "2025-11-17", "2026-02-09"][i % 3]);
      const { id } = await createTest(tx, office, { sectionId: sec.id, subjectId: sub.id, title: `Unit Test ${i + 1}`, date, maxMarks: 20, passingMarks: 7, syllabus: null }, addDays(date, 1));
      await saveMarks(tx, office, id, marksFor(sec.id, 20), today);
      await submitSheet(tx, office, id, today);
      await publishTest(tx, office, id, today);
    }
  }
}

/** March's diary in these sections, from the subject teachers that year. */
async function seedDiary(tx: Tx, school: SeededSchool, sectionIds: string[], seed: number) {
  const rand = rng(seed);
  const sessionId = school.previousSessionId;
  const assigned = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, userId: staff.userId, subject: subjects.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(subjects, eq(subjects.id, teacherAssignments.subjectId))
    .where(and(eq(teacherAssignments.sessionId, sessionId), inArray(teacherAssignments.sectionId, sectionIds)));
  const rows: (typeof diaryEntries.$inferInsert)[] = [];
  for (let date = "2026-02-02"; date <= "2026-03-27"; date = addDays(date, 1)) {
    if (!schoolDay(date)) continue;
    for (const sectionId of sectionIds) {
      for (const a of assigned.filter((x) => x.sectionId === sectionId)) {
        if (rand() < 0.7) continue;
        const bank = TEXTS[a.subject] ?? TEXTS.English;
        const homework = rand() < 0.7;
        const list = homework ? bank.homework : bank.classwork;
        rows.push({
          schoolId: school.id,
          sessionId,
          sectionId,
          subjectId: a.subjectId,
          date,
          type: homework ? "homework" : "classwork",
          body: list[Math.floor(rand() * list.length)],
          dueDate: homework ? nextSchoolDay(addDays(date, 1)) : null,
          postedBy: a.userId,
          createdAt: new Date(`${date}T1${Math.floor(rand() * 5)}:${String(Math.floor(rand() * 60)).padStart(2, "0")}:00+05:30`),
        });
      }
    }
  }
  for (let i = 0; i < rows.length; i += 1000) await tx.insert(diaryEntries).values(rows.slice(i, i + 1000));
  return rows.length;
}

/** A few of last year's notices, already read, for the demo parents only. */
async function seedNotices(tx: Tx, school: SeededSchool, items: { title: string; body: string; at: string; sectionId?: string; readers: { userId: string; studentIds: string[] }[] }[]) {
  const principal = school.staffByEmp.get("EMP001") ?? school.staffByEmp.values().next().value!;
  for (const n of items) {
    const at = new Date(`${n.at}T10:30:00+05:30`);
    const [a] = await tx
      .insert(announcements)
      .values({ schoolId: school.id, sessionId: school.previousSessionId, title: n.title, body: n.body, publishedAt: at, createdAt: at, recipients: n.readers.length, sentBy: principal.userId, senderLabel: "Principal", surface: "admin" })
      .returning({ id: announcements.id });
    await tx.insert(announcementAudiences).values({ schoolId: school.id, announcementId: a.id, kind: n.sectionId ? "section" : "parents", targetId: n.sectionId ?? null });
    await tx.insert(announcementReads).values(n.readers.map((r) => ({ schoolId: school.id, announcementId: a.id, userId: r.userId, role: "family" as const, studentIds: r.studentIds, readAt: new Date(at.getTime() + 3 * 3600_000) })));
  }
  return items.length;
}

export async function seedPastYear(tx: Tx, ctx: SeedContext) {
  const { a, b, family } = ctx;
  const la = await lastYearSections(tx, a);
  const lb = await lastYearSections(tx, b);
  const sa = ["6-B", "2-A"].map((l) => la.get(l)!.id);
  const sb = [lb.get("4-A")!.id];

  // where each demo child was last year
  const place = async (school: SeededSchool, studentId: string, sectionId: string) => {
    const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(${enrollments.rollNumber}), 0)::int` }).from(enrollments).where(eq(enrollments.sectionId, sectionId));
    await tx.insert(enrollments).values({ schoolId: school.id, sessionId: school.previousSessionId, studentId, sectionId, rollNumber: n + 1, fromDate: "2025-04-01", toDate: "2026-03-31", status: "promoted" });
  };
  await place(a, family.aarav.id, la.get("6-B")!.id);
  await place(a, family.ishaan.id, la.get("6-B")!.id);
  await place(a, family.diya.id, la.get("2-A")!.id);
  await place(b, family.kabir.id, lb.get("4-A")!.id);

  await seedCalendar(tx, a, a.staffByEmp.get("EMP001")!.userId);
  await seedCalendar(tx, b, b.staffByEmp.values().next().value!.userId);
  const lessons =
    (await seedTimetable(tx, { ...a, currentSessionId: a.previousSessionId, sectionsByLabel: la }, { juniorUpTo: 8, leaveEmpty: [], seed: 818 })) +
    (await seedTimetable(tx, { ...b, currentSessionId: b.previousSessionId, sectionsByLabel: lb }, { juniorUpTo: null, leaveEmpty: [], seed: 819 }));
  const marks = (await seedRegisters(tx, a, sa, 717)) + (await seedRegisters(tx, b, sb, 718));
  const diary = (await seedDiary(tx, a, sa, 820)) + (await seedDiary(tx, b, sb, 821));

  // results: written while the year is open for it, then closed again, so the audit log
  // reads as the year it was rather than as corrections to a closed year
  const before = new Set((await tx.select({ id: outboxEvents.id }).from(outboxEvents)).map((e) => e.id));
  await tx.update(academicSessions).set({ status: "upcoming" }).where(eq(academicSessions.id, a.previousSessionId));
  await seedResults(tx, a, ["6-B", "2-A"].map((l) => la.get(l)!.classId), [{ section: "6-B", subject: "Mathematics", n: 3 }, { section: "6-B", subject: "Science", n: 2 }, { section: "2-A", subject: "EVS", n: 2 }], la);
  await tx.update(academicSessions).set({ status: "closed" }).where(eq(academicSessions.id, a.previousSessionId));
  // keep the calendar entries these set off, but no "results are out" alerts for a year ago
  const fresh = (await tx.select({ id: outboxEvents.id, name: outboxEvents.name }).from(outboxEvents)).filter((e) => !before.has(e.id));
  const results = fresh.filter((e) => e.name === "ResultsPublished").map((e) => e.id);
  if (results.length) await tx.delete(outboxEvents).where(inArray(outboxEvents.id, results));
  const sheets = fresh.filter((e) => e.name === "DateSheetPublished").map((e) => e.id);
  if (sheets.length) await tx.update(outboxEvents).set({ payload: sql`jsonb_set(${outboxEvents.payload}, '{notify}', 'false')` }).where(inArray(outboxEvents.id, sheets));

  const [anita] = await tx.select({ id: users.id }).from(users).where(eq(users.mobile, "9200000001"));
  const [sunita] = await tx.select({ id: users.id }).from(users).where(eq(users.mobile, "9200000002"));
  const both = [
    { userId: anita.id, studentIds: [family.aarav.id, family.diya.id] },
    { userId: sunita.id, studentIds: [family.ishaan.id] },
  ];
  const sixB = [
    { userId: anita.id, studentIds: [family.aarav.id] },
    { userId: sunita.id, studentIds: [family.ishaan.id] },
  ];
  const notices =
    (await seedNotices(tx, a, [
      { title: "Summer vacation from 17 May", body: "School closes for summer on Saturday, 17 May and reopens on Tuesday, 1 July. Holiday homework is in the diary.", at: "2025-05-10", readers: both },
      { title: "Half-yearly date sheet", body: "The Half-yearly exams start on Monday, 15 September. The date sheet is under Results.", at: "2025-09-01", readers: both },
      { title: "Science project: models due 23 January", body: "Class 6-B: bring your working model for the science project by Friday, 23 January.", at: "2026-01-12", sectionId: la.get("6-B")!.id, readers: sixB },
      { title: "Result day on 28 March", body: "Report cards will be handed over on Saturday, 28 March, 9 AM to 12 noon. Please meet the class teacher.", at: "2026-03-20", readers: both },
    ])) +
    (await seedNotices(tx, b, [{ title: "Annual Day rehearsals", body: "Rehearsals for Annual Day run after school until 4 PM this week.", at: "2026-01-19", readers: [{ userId: anita.id, studentIds: [family.kabir.id] }] }]));
  console.log(`  last year: ${lessons} lessons, ${marks} attendance marks, ${diary} diary entries, ${notices} notices, results for 6-B and 2-A`);
}
