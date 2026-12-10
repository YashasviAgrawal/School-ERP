/**
 * Module 8 — bell schedules, the clash-checked timetable, the class diary and its daily
 * digest, the teacher's "today", the app endpoints and rollover.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, like, sql } from "drizzle-orm";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schoolModules, schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { notifications } from "@/server/core/notifications/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import type { AcademicActor } from "@/server/core/academics/common";
import { createSession } from "@/server/core/academics/sessions";
import { addStandardClasses, createSections, createSubjects, listClasses } from "@/server/core/academics/structure";
import { setTeacher } from "@/server/core/academics/assignments";
import { copyStructure, createNextSession } from "@/server/core/academics/rollover";
import { drainOutbox } from "./helpers/outbox";
import { staff } from "@/server/core/people/schema";
import { admitStudent } from "@/server/core/people/students";
import { addStaff } from "@/server/core/people/staff";
import "@/server/modules/handlers";
import { observe } from "./helpers/contract";
import { NextRequest } from "next/server";
import { signAccessToken } from "@/server/core/identity/tokens";
import { GET as todayGET } from "@/app/api/teacher/v1/me/today/route";
import { GET as diaryGET } from "@/app/api/family/v1/students/[id]/diary/route";
import { POST as seenPOST } from "@/app/api/family/v1/students/[id]/diary/seen/route";
import { timetableSlots } from "@/server/modules/timetable/schema";
import { diaryDigests } from "@/server/modules/diary/schema";
import {
  copyDay,
  deleteSchedule,
  listSchedules,
  saveSchedule,
  scheduleFor,
  sectionWeek,
  setSlot,
  teacherWeek,
  type ScheduleInput,
} from "@/server/modules/timetable/service";
import {
  deleteEntry,
  dueOn,
  familiesIn,
  getEntry,
  markSeen,
  monitorDay,
  postEntry,
  sectionDiary,
  updateEntry,
  type DiaryActor,
  type Upload,
} from "@/server/modules/diary/service";
import { sendDiaryDigests } from "@/server/modules/diary/handlers";
import { teacherToday } from "@/server/modules/teacher-today";
import { addDays } from "@/lib/dates";

const S = "beef0e0e-0000-4000-8000-0000000000c4";
const PREFIX = "9876535";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
const TZ = "Asia/Kolkata";
const TODAY = "2026-12-08"; // a Tuesday
const TUE = 2;
const AT_930 = new Date("2026-12-08T04:00:00Z"); // 9:30 am in Lucknow

let principal: AcademicActor;
let session: { id: string; startDate: string; endDate: string };
let classId: Record<string, string> = {};
const sec: Record<string, string> = {};
const sub: Record<string, string> = {};
const kids: Record<string, string> = {};
const people: Record<string, { userId: string; staffId: string }> = {};
const ids: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: principal.userId }, fn);
const perms = (userId: string) => withTenant({ schoolId: S, userId }, (tx) => loadPermissionSet(tx, S, userId, session.id));
const teacher = async (who: "neha" | "sam", surface: "teacher" | "admin" = "teacher"): Promise<DiaryActor> => ({
  schoolId: S,
  userId: people[who].userId,
  name: who === "neha" ? "Neha Sharma" : "Sam Iyer",
  timeZone: TZ,
  surface,
  perms: await perms(people[who].userId),
});
const office = async (): Promise<DiaryActor> => ({ schoolId: S, userId: principal.userId, name: principal.name, timeZone: TZ, surface: "admin", perms: await perms(principal.userId) });

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");
const photo = (name = "page-12.png"): Upload => ({ name, type: "image/png", data: PNG });

const SENIOR: ScheduleInput["rows"] = [
  { kind: "period", start: "08:10", end: "08:50" },
  { kind: "period", start: "08:50", end: "09:30" },
  { kind: "period", start: "09:30", end: "10:10" },
  { kind: "break", label: "Lunch", start: "10:10", end: "10:40" },
  { kind: "period", start: "10:40", end: "11:20" },
  { kind: "period", start: "11:20", end: "12:00" },
  { kind: "period", start: "12:00", end: "12:40" },
];
const JUNIOR: ScheduleInput["rows"] = [
  { kind: "period", start: "08:20", end: "08:55" },
  { kind: "period", start: "08:55", end: "09:30" },
  { kind: "period", start: "09:30", end: "10:10" },
  { kind: "period", start: "10:10", end: "10:40" },
];

async function settle() {
  for (let i = 0; i < 100; i++) {
    await drainOutbox();
    const [{ n }] = await withSystem((tx) =>
      tx.select({ n: sql<number>`count(*)::int` }).from(outboxEvents).where(and(eq(outboxEvents.schoolId, S), eq(outboxEvents.status, "pending"))),
    );
    if (!n) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("outbox did not settle");
}

const inbox = (type: string) => withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.schoolId, S), eq(notifications.type, type))));
const audits = (prefix: string) => withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), like(auditLogs.action, `${prefix}%`))));

async function cleanup() {
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(eq(auditLogs.schoolId, S));
    await tx.delete(outboxEvents).where(eq(outboxEvents.schoolId, S));
    await tx.delete(schools).where(eq(schools.id, S));
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AT_930);
  await cleanup();
  await withSystem(async (tx) => {
    await tx.insert(schools).values({ id: S, code: "TTD-T", name: "Timetable Test School", timeZone: TZ, status: "active" });
    await tx.insert(schoolModules).values(["attendance", "calendar", "timetable", "diary"].map((moduleKey) => ({ schoolId: S, moduleKey, enabled: true })));
  });
  const [p] = await withSystem((tx) => tx.insert(users).values({ mobile: m(0), name: "Pia Principal" }).returning());
  principal = { schoolId: S, userId: p.id, name: p.name };
  await withTenant({ schoolId: S }, async (tx) => {
    const r = await seedDefaultRoles(tx, S);
    await tx.insert(staff).values({ schoolId: S, userId: p.id, employeeNo: "EMP001", designation: "Principal" });
    await tx.insert(userRoles).values({ schoolId: S, userId: p.id, roleId: r.principal });
  });
  await run(async (tx) => {
    session = await createSession(tx, principal, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" });
    await addStandardClasses(tx, principal, ["Class 1", "Class 7"]);
    const cls = await listClasses(tx, S);
    classId = Object.fromEntries(cls.map((c) => [c.name, c.id]));
    await createSections(tx, principal, session.id, classId["Class 7"], ["A", "B"]);
    await createSections(tx, principal, session.id, classId["Class 1"], ["A"]);
    await createSubjects(tx, principal, session.id, classId["Class 7"], [
      { name: "Mathematics", color: "#2563eb" },
      { name: "English", color: "#db2777" },
    ]);
    await createSubjects(tx, principal, session.id, classId["Class 1"], [{ name: "EVS", color: "#16a34a" }]);
  });
  const rows = await run((tx) => tx.execute<{ id: string; label: string }>(sql`select s.id, c.short_name || '-' || s.name as label from sections s join classes c on c.id = s.class_id where s.school_id = ${S}`));
  for (const r of rows) sec[r.label] = r.id;
  const subs = await run((tx) => tx.execute<{ id: string; name: string; short: string }>(sql`select s.id, s.name, c.short_name as short from subjects s join classes c on c.id = s.class_id where s.school_id = ${S}`));
  for (const s of subs) sub[s.name] = s.id;

  await run(async (tx) => {
    // 7-B: Aarav (both parents on the app) and Kabir; 7-A: Diya
    const admit = async (firstName: string, sectionId: string, guardians: { relation: "father" | "mother"; mobile: string }[]) =>
      (
        await admitStudent(
          tx,
          principal,
          { firstName, lastName: "Test", sectionId, admissionDate: "2026-04-01", guardians: guardians.map((g) => ({ ...g, name: `${firstName}'s ${g.relation}` })) },
          { silent: true },
        )
      ).student.id;
    kids.Aarav = await admit("Aarav", sec["7-B"], [
      { relation: "father", mobile: m(10) },
      { relation: "mother", mobile: m(11) },
    ]);
    kids.Kabir = await admit("Kabir", sec["7-B"], [{ relation: "father", mobile: m(12) }]);
    kids.Diya = await admit("Diya", sec["7-A"], [{ relation: "father", mobile: m(13) }]);

    // Neha: Maths in 7-A and 7-B, class teacher of 7-B. Sam: English in both. Jaya: EVS in 1-A.
    for (const [key, name, mobile] of [
      ["neha", "Neha Sharma", m(1)],
      ["sam", "Sam Iyer", m(2)],
      ["jaya", "Jaya Rao", m(3)],
    ] as const) {
      const r = await addStaff(tx, principal, { name, mobile, designation: "Teacher" });
      people[key] = { userId: r.userId, staffId: r.staff.id };
    }
    await setTeacher(tx, principal, { sectionId: sec["7-B"], subjectId: null, staffId: people.neha.staffId });
    for (const s of ["7-A", "7-B"]) {
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.Mathematics, staffId: people.neha.staffId });
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.English, staffId: people.sam.staffId });
    }
    await setTeacher(tx, principal, { sectionId: sec["1-A"], subjectId: sub.EVS, staffId: people.jaya.staffId });
  });
  await settle();
  await withSystem((tx) => tx.delete(notifications).where(eq(notifications.schoolId, S)));
  await run((tx) => tx.execute(sql`update enrollments set from_date = '2026-04-01' where school_id = ${S}`));
});

afterAll(async () => {
  vi.useRealTimers();
  await cleanup();
  await sqlClient.end();
});

describe("bell schedules", () => {
  it("checks the rows: end after start, in order, at least one period", async () => {
    const base = { sessionId: session.id, name: "Senior wing", days: [1, 2, 3, 4, 5, 6] };
    await expect(run((tx) => saveSchedule(tx, principal, { ...base, rows: [{ kind: "period", start: "09:00", end: "08:20" }] }))).rejects.toThrow(/end time must be after/);
    await expect(
      run((tx) =>
        saveSchedule(tx, principal, {
          ...base,
          rows: [
            { kind: "period", start: "08:00", end: "08:40" },
            { kind: "period", start: "08:30", end: "09:10" },
          ],
        }),
      ),
    ).rejects.toThrow(/Row 2 starts at 8:30 AM, before the row above ends \(8:40 AM\)/);
    await expect(run((tx) => saveSchedule(tx, principal, { ...base, rows: [{ kind: "break", start: "10:00", end: "10:30" }] }))).rejects.toThrow(/at least one teaching period/);
    await expect(run((tx) => saveSchedule(tx, principal, { ...base, days: [], rows: SENIOR }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("the first schedule is the main one; periods are numbered and breaks are not", async () => {
    ids.senior = (await run((tx) => saveSchedule(tx, principal, { sessionId: session.id, name: "Senior wing", days: [1, 2, 3, 4, 5, 6], rows: SENIOR }))).id;
    const [s] = await run((tx) => listSchedules(tx, S, session.id));
    expect(s).toMatchObject({ name: "Senior wing", isDefault: true, classIds: [], periodCount: 6, days: [1, 2, 3, 4, 5, 6] });
    expect(s.rows.map((r) => r.periodNo)).toEqual([1, 2, 3, null, 4, 5, 6]);
    expect(s.rows[3]).toMatchObject({ kind: "break", label: "Lunch" });
  });

  it("another schedule is for the classes picked for it; the main one can't be deleted", async () => {
    const junior = { sessionId: session.id, name: "Junior wing", days: [1, 2, 3, 4, 5], rows: JUNIOR };
    await expect(run((tx) => saveSchedule(tx, principal, junior))).rejects.toThrow(/Pick the classes/);
    await expect(run((tx) => saveSchedule(tx, principal, { ...junior, name: "senior WING", classIds: [classId["Class 1"]] }))).rejects.toMatchObject({ code: "DUPLICATE" });
    ids.junior = (await run((tx) => saveSchedule(tx, principal, { ...junior, classIds: [classId["Class 1"]] }))).id;
    const list = await run((tx) => listSchedules(tx, S, session.id));
    expect(scheduleFor(list, classId["Class 1"])!.name).toBe("Junior wing");
    expect(scheduleFor(list, classId["Class 7"])!.name).toBe("Senior wing");
    await expect(run((tx) => deleteSchedule(tx, principal, ids.senior))).rejects.toMatchObject({ code: "DEFAULT_SCHEDULE" });
    const log = await audits("timetable.bells");
    expect(log.map((a) => a.action)).toEqual(["timetable.bells_created", "timetable.bells_created"]);
  });
});

describe("the timetable", () => {
  const put = (section: string, day: number, periodNo: number, subject: string | null, who: "neha" | "sam" | "jaya" | null, label?: string) =>
    run((tx) => setSlot(tx, principal, { sectionId: sec[section], day, periodNo, subjectId: subject ? sub[subject] : null, staffId: who ? people[who].staffId : null, label }));

  it("acceptance: a teacher can't be in two classes in the same period", async () => {
    await put("7-A", TUE, 1, "Mathematics", "neha");
    const clash = put("7-B", TUE, 1, "Mathematics", "neha");
    await expect(clash).rejects.toMatchObject({
      code: "TEACHER_CLASH",
      message: "Neha Sharma already teaches Class 7-A (Mathematics) in period 1 on Tuesday, 8:10 AM–8:50 AM. Pick another teacher or period.",
    });
    // saving the same cell again is not a clash with itself; the next period is free
    await put("7-A", TUE, 1, "Mathematics", "neha");
    await put("7-B", TUE, 2, "Mathematics", "neha");
    await put("7-B", TUE, 1, "English", "sam");
    const n = await run((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(timetableSlots).where(eq(timetableSlots.staffId, people.neha.staffId)));
    expect(n[0].n).toBe(2);
  });

  it("clashes are checked by the clock across wings with different bells", async () => {
    // Junior P2 is 8:55–9:30, which overlaps Neha's senior P2 in 7-B (8:50–9:30)
    await expect(put("1-A", TUE, 2, "EVS", "neha")).rejects.toThrow(/already teaches Class 7-B \(Mathematics\) in period 2 on Tuesday, 8:50 AM–9:30 AM/);
    // Junior P4 (10:10–10:40) falls in the senior lunch, so she is free
    await put("1-A", TUE, 4, "EVS", "neha");
  });

  it("refuses a subject from another class, a day the class doesn't meet and a period that doesn't exist", async () => {
    await expect(put("7-B", TUE, 3, "EVS", "neha")).rejects.toThrow(/isn't taught in Class 7-B/);
    await expect(put("1-A", 6, 1, "EVS", "jaya")).rejects.toThrow(/Class 1-A has no lessons on Saturdays/);
    await expect(put("7-B", TUE, 7, "English", "sam")).rejects.toThrow(/only 6 periods/);
    // an activity with no subject, then cleared
    expect(await put("7-B", TUE, 3, null, null, "Library")).toMatchObject({ cleared: false });
    expect(await put("7-B", TUE, 3, null, null)).toEqual({ cleared: true });
    const log = await audits("timetable.slot");
    expect(log.filter((a) => a.action === "timetable.slot_cleared")).toHaveLength(1);
    expect(log.find((a) => a.summary?.includes("Library"))?.summary).toBe("Class 7-B · Tuesday period 3: Library");
  });

  it("copying a day skips lessons whose teacher is busy elsewhere", async () => {
    await put("7-A", 3, 2, "Mathematics", "neha"); // Neha is in 7-A on Wednesday P2
    await expect(run((tx) => copyDay(tx, principal, { sectionId: sec["7-B"], fromDay: 5, toDays: [6] }))).rejects.toThrow(/Friday is empty/);
    const res = await run((tx) => copyDay(tx, principal, { sectionId: sec["7-B"], fromDay: TUE, toDays: [3, 4, TUE] }));
    expect(res).toEqual({ copied: 3, skipped: ["Wed P2: teacher busy in 7-A"], days: 2 });
  });

  it("a teacher's week and a class's week", async () => {
    const week = await run((tx) => teacherWeek(tx, S, session.id, people.neha.staffId));
    expect(week.plan.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(week.total).toBe(5);
    expect(week.schedule!.name).toBe("Senior wing");
    expect(week.plan[1].periods.map((p) => [p.section!.label, p.periodNo, p.start])).toEqual([
      ["7-A", 1, "08:10"],
      ["7-B", 2, "08:50"],
      ["1-A", 4, "10:10"],
    ]);
    const cls = await run((tx) => sectionWeek(tx, S, sec["7-B"]));
    expect(cls.days).toHaveLength(6);
    expect(cls.filled).toBe(5);
    const tue = cls.days.find((d) => d.day === TUE)!.rows;
    expect(tue.map((r) => r.subject?.name ?? r.label ?? null)).toEqual(["English", "Mathematics", null, "Lunch", null, null, null]);
    expect(tue[0].teacher).toMatchObject({ name: "Sam Iyer" });
  });

  it("shortening the bells clears lessons that no longer fit and says how many", async () => {
    await put("7-A", 6, 6, "Mathematics", "neha");
    const res = await run((tx) => saveSchedule(tx, principal, { id: ids.senior, sessionId: session.id, name: "Senior wing", days: [1, 2, 3, 4, 5], rows: SENIOR.slice(0, 6) }));
    expect(res.removed).toBe(1);
    const [s] = await run((tx) => listSchedules(tx, S, session.id));
    expect(s).toMatchObject({ isDefault: true, periodCount: 5, days: [1, 2, 3, 4, 5] });
    const n = await run((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(timetableSlots).where(eq(timetableSlots.day, 6)));
    expect(n[0].n).toBe(0);
  });
});

describe("the class diary", () => {
  it("a teacher posts homework with a photo; it is audited and raised as an event", async () => {
    const neha = await teacher("neha");
    const { id } = await run((tx) =>
      postEntry(tx, neha, { sectionId: sec["7-B"], subjectId: sub.Mathematics, date: TODAY, type: "homework", body: "Exercise 4.2, questions 1 to 10.", dueDate: "2026-12-10" }, [photo()], TODAY),
    );
    ids.homework = id;
    const e = await run((tx) => getEntry(tx, S, id));
    expect(e).toMatchObject({ sectionLabel: "7-B", type: "homework", dueDate: "2026-12-10", subject: { name: "Mathematics" }, postedBy: { name: "Neha Sharma" }, seen: 0 });
    expect(e!.files).toHaveLength(1);
    expect(e!.files[0]).toMatchObject({ name: "page-12.png", isImage: true });
    expect(e!.files[0].url).toMatch(/^\/api\/files\?k=/);
    const events = await withSystem((tx) => tx.select().from(outboxEvents).where(and(eq(outboxEvents.schoolId, S), eq(outboxEvents.name, "DiaryPosted"))));
    expect(events.map((x) => x.payload)).toEqual([{ entryId: id, sectionId: sec["7-B"], date: TODAY }]);
    const [a] = await audits("diary.posted");
    expect(a.summary).toMatch(/^Homework for Class 7-B · Mathematics on /);
    await settle();
  });

  it("subject teachers post only their subject; general notes are the class teacher's", async () => {
    const sam = await teacher("sam");
    const neha = await teacher("neha");
    const entry = (sectionId: string, subjectId: string | null, type: "homework" | "classwork" | "note" = "classwork") => ({ sectionId, subjectId, date: TODAY, type, body: "Read chapter 6." });
    await expect(run((tx) => postEntry(tx, sam, entry(sec["7-B"], sub.Mathematics), [], TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run((tx) => postEntry(tx, sam, entry(sec["7-B"], null, "note"), [], TODAY))).rejects.toThrow(/only its class teacher can/);
    await expect(run((tx) => postEntry(tx, neha, entry(sec["7-B"], sub.EVS), [], TODAY))).rejects.toThrow(/isn't taught in Class 7-B/);
    await expect(run((tx) => postEntry(tx, neha, entry(sec["7-A"], null, "note"), [], TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    ids.note = (await run((tx) => postEntry(tx, neha, { ...entry(sec["7-B"], null, "note"), body: "Bring a sweater tomorrow." }, [], TODAY))).id;
    ids.classwork7a = (await run((tx) => postEntry(tx, sam, entry(sec["7-A"], sub.English), [], TODAY))).id;
  });

  it("keeps to the date window, due dates and attachment rules", async () => {
    const neha = await teacher("neha");
    const base = { sectionId: sec["7-B"], subjectId: sub.Mathematics, body: "Revise tables.", type: "homework" as "homework" | "classwork" };
    const post = (extra: Partial<typeof base> & { date: string; dueDate?: string | null }, uploads: Upload[] = []) =>
      run((tx) => postEntry(tx, neha, { ...base, ...extra }, uploads, TODAY));
    await expect(post({ date: addDays(TODAY, -8) })).rejects.toThrow(/last 7 days/);
    await expect(post({ date: addDays(TODAY, 15) })).rejects.toThrow(/14 days ahead/);
    await expect(post({ date: TODAY, dueDate: "2026-12-07" })).rejects.toThrow(/due date can't be before/);
    await expect(post({ date: TODAY }, [photo("1.png"), photo("2.png"), photo("3.png"), photo("4.png"), photo("5.png"), photo("6.png")])).rejects.toThrow(/at most 5 files/);
    await expect(post({ date: TODAY }, [{ name: "notes.txt", type: "text/plain", data: Buffer.from("hi") }])).rejects.toThrow(/isn't a photo or PDF/);
    // classwork never carries a due date; a week back is still allowed
    const { id } = await post({ date: addDays(TODAY, -7), type: "classwork", dueDate: "2026-12-20" });
    expect((await run((tx) => getEntry(tx, S, id)))!.dueDate).toBeNull();
    await run((tx) => deleteEntry(tx, neha, id));
  });

  it("only the author edits; the office can remove; editing can drop attachments", async () => {
    const neha = await teacher("neha");
    const sam = await teacher("sam");
    const edit = { sectionId: sec["7-B"], subjectId: sub.Mathematics, date: TODAY, type: "homework" as const, body: "Exercise 4.2, questions 1 to 12.", dueDate: "2026-12-10" };
    await expect(run((tx) => updateEntry(tx, sam, ids.homework, edit, [], TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run((tx) => updateEntry(tx, neha, ids.homework, { ...edit, sectionId: sec["7-A"] }, [], TODAY))).rejects.toThrow(/can't move to another class/);
    await run((tx) => updateEntry(tx, neha, ids.homework, { ...edit, keepFileIds: [] }, [], TODAY));
    const e = await run((tx) => getEntry(tx, S, ids.homework));
    expect(e).toMatchObject({ body: "Exercise 4.2, questions 1 to 12.", files: [] });
    expect(e!.editedAt).toBeInstanceOf(Date);

    // a teacher can't remove someone else's post, even from the office screen; the office can
    const { id } = await run((tx) => postEntry(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, date: TODAY, type: "classwork", body: "Wrong class, sorry." }, [], TODAY));
    await expect(run(async (tx) => deleteEntry(tx, await teacher("neha", "admin"), id))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await run(async (tx) => deleteEntry(tx, await office(), id));
    const day = await run((tx) => sectionDiary(tx, S, sec["7-B"], TODAY));
    expect(day.map((x) => x.id)).not.toContain(id);
    const log = await audits("diary.");
    expect(log.filter((a) => a.action === "diary.deleted").map((a) => a.actorName).sort()).toEqual(["Neha Sharma", "Pia Principal"]);
    expect(log.filter((a) => a.action === "diary.edited")).toHaveLength(1);
    await settle();
  });

  it("a parent's “Seen” counts once per child and only for the child's class", async () => {
    const [father] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(10))));
    const day = await run((tx) => sectionDiary(tx, S, sec["7-B"], TODAY));
    expect(day.map((x) => x.type)).toEqual(["note", "homework"]); // general notes first
    const marked = await run((tx) => markSeen(tx, S, father.id, { id: kids.Aarav, sectionId: sec["7-B"] }, [...day.map((x) => x.id), ids.classwork7a]));
    expect(marked).toEqual({ marked: 2 });
    expect(await run((tx) => markSeen(tx, S, father.id, { id: kids.Aarav, sectionId: sec["7-B"] }, day.map((x) => x.id)))).toEqual({ marked: 0 });
    const forAarav = await run((tx) => sectionDiary(tx, S, sec["7-B"], TODAY, kids.Aarav));
    const forKabir = await run((tx) => sectionDiary(tx, S, sec["7-B"], TODAY, kids.Kabir));
    expect(forAarav.map((x) => [x.seen, x.seenByMe])).toEqual([
      [1, true],
      [1, true],
    ]);
    expect(forKabir.every((x) => x.seenByMe === false)).toBe(true);
    expect((await run((tx) => familiesIn(tx, S, [sec["7-B"]], TODAY))).get(sec["7-B"])).toBe(2);
    // homework set today shows on the day it's due, not today
    expect((await run((tx) => dueOn(tx, S, sec["7-B"], "2026-12-10"))).map((x) => x.id)).toEqual([ids.homework]);
    expect(await run((tx) => dueOn(tx, S, sec["7-B"], TODAY))).toEqual([]);
    const monitor = await run((tx) => monitorDay(tx, S, session.id, TODAY));
    expect(monitor.map((s) => [s.label, s.counts])).toEqual([
      ["1-A", { homework: 0, classwork: 0, note: 0 }],
      ["7-A", { homework: 0, classwork: 1, note: 0 }],
      ["7-B", { homework: 1, classwork: 0, note: 1 }],
    ]);
  });

  it("families get one digest per child at the school's time, once; later posts are sent straight away", async () => {
    expect(await sendDiaryDigests(new Date("2026-12-08T12:00:00Z"), [S])).toBe(0); // 5:30 pm — not yet
    expect(await withSystem((tx) => tx.select().from(diaryDigests).where(eq(diaryDigests.schoolId, S)))).toHaveLength(0);
    // 6:05 pm: Aarav's two parents, Kabir's father (7-B) and Diya's father (7-A)
    expect(await sendDiaryDigests(new Date("2026-12-08T12:35:00Z"), [S])).toBe(4);
    const digests = await inbox("diary.digest");
    expect(digests.map((n) => n.title).sort()).toEqual(["Today's diary for Aarav", "Today's diary for Aarav", "Today's diary for Diya", "Today's diary for Kabir"]);
    expect(digests.find((n) => n.title.endsWith("Kabir"))!.body).toBe("1 homework, 1 note · Mathematics");
    expect(digests.every((n) => n.audience === "family" && n.studentId && n.link === `/family/diary?date=${TODAY}`)).toBe(true);
    expect(await sendDiaryDigests(new Date("2026-12-08T13:00:00Z"), [S])).toBe(0); // never twice

    // posted after the digest went out: 7-B's families hear about it now
    const sam = await teacher("sam");
    await run((tx) => postEntry(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, date: TODAY, type: "homework", body: "Learn the poem by heart." }, [], TODAY));
    // for tomorrow: waits for tomorrow's digest
    await run((tx) => postEntry(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, date: "2026-12-09", type: "classwork", body: "Grammar test practice." }, [], TODAY));
    await settle();
    const late = await inbox("diary.posted");
    expect(late.map((n) => n.title).sort()).toEqual(["New homework for Aarav · English", "New homework for Aarav · English", "New homework for Kabir · English"]);
  });
});

describe("a teacher's day", () => {
  const today = async (now: Date) =>
    run(async (tx) =>
      teacherToday(tx, { schoolId: S, timeZone: TZ, session, staffId: people.neha.staffId, perms: await loadPermissionSet(tx, S, people.neha.userId, session.id), classTeacherOf: [sec["7-B"]] }, now),
    );

  it("lists today's lessons in time order and what still needs doing", async () => {
    const t = await today(AT_930);
    expect(t.date).toBe(TODAY);
    expect(t.periods.map((p) => p.section!.label)).toEqual(["7-A", "7-B", "1-A"]);
    // 7-B's register isn't taken; 7-A Maths was taught at 8:10 with nothing in the diary.
    // 7-B Maths is posted, and Neha doesn't post for 1-A's EVS.
    expect(t.pending).toEqual([
      { type: "attendance", sectionId: sec["7-B"], label: "7-B" },
      { type: "diary", sectionId: sec["7-A"], label: "7-A", subjectId: sub.Mathematics, subject: "Mathematics", after: "08:50" },
    ]);
  });

  it("doesn't ask for the diary before the lesson has happened", async () => {
    const early = await today(new Date("2026-12-08T02:30:00Z")); // 8:00 am
    expect(early.pending.map((p) => p.type)).toEqual(["attendance"]);
    const sunday = await today(new Date("2026-12-13T04:00:00Z"));
    expect(sunday.day.kind).toBe("weekly_off");
    expect(sunday.periods).toEqual([]);
  });
});

describe("REST API for the apps", () => {
  const call = async (
    handler: (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>,
    url: string,
    params: Record<string, string>,
    init: { token?: string; method?: string; body?: unknown } = {},
  ) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }), {
      params: Promise.resolve(params),
    });
    const json = await res.json();
    observe(init.method ?? "GET", url, res.status, json, res.headers.get("content-type"));
    return { status: res.status, json };
  };
  const parent = async (mobile: string, children: string[]) => {
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, mobile)));
    return signAccessToken({ sub: u.id, srf: "family", cid: "test-app", did: "test-device", stu: children });
  };

  it("GET /me/today gives the teacher app the day", async () => {
    vi.setSystemTime(AT_930);
    const token = await signAccessToken({ sub: people.neha.userId, srf: "teacher", cid: "test-app", did: "test-device", sch: S });
    const res = await call(todayGET, "/api/teacher/v1/me/today", {}, { token });
    expect(res.status).toBe(200);
    expect(res.json.date).toBe(TODAY);
    expect(res.json.day).toEqual({ kind: "working", title: null });
    expect(res.json.periods.map((p: { section: { label: string }; start: string }) => `${p.section.label} ${p.start}`)).toEqual(["7-A 08:10", "7-B 08:50", "1-A 10:10"]);
    expect(res.json.pending.map((p: { type: string }) => p.type)).toEqual(["attendance", "diary"]);
    expect((await call(todayGET, "/api/teacher/v1/me/today", {})).status).toBe(401);
  });

  it("the parent app reads the diary and marks it seen — only for its own children", async () => {
    const token = await parent(m(12), [kids.Kabir]);
    const got = await call(diaryGET, `/api/family/v1/students/${kids.Kabir}/diary?date=${TODAY}`, { id: kids.Kabir }, { token });
    expect(got.status).toBe(200);
    expect(got.json.seenAcknowledgement).toBe(true);
    expect(got.json.entries.map((e: { type: string; subject: { name: string } | null; seen: boolean }) => [e.type, e.subject?.name ?? null, e.seen])).toEqual([
      ["note", null, false],
      ["homework", "Mathematics", false],
      ["homework", "English", false],
    ]);
    const due = await call(diaryGET, `/api/family/v1/students/${kids.Kabir}/diary?date=2026-12-10`, { id: kids.Kabir }, { token });
    expect(due.json.due.map((e: { body: string }) => e.body)).toEqual(["Exercise 4.2, questions 1 to 12."]);

    const entryIds = got.json.entries.map((e: { id: string }) => e.id);
    const seen = await call(seenPOST, `/api/family/v1/students/${kids.Kabir}/diary/seen`, { id: kids.Kabir }, { token, method: "POST", body: { entryIds } });
    expect(seen).toMatchObject({ status: 200, json: { marked: 3 } });
    const after = await call(diaryGET, `/api/family/v1/students/${kids.Kabir}/diary?date=${TODAY}`, { id: kids.Kabir }, { token });
    expect(after.json.entries.every((e: { seen: boolean }) => e.seen)).toBe(true);

    // Diya isn't in this token, and a forged token for Aarav is refused
    expect((await call(diaryGET, `/api/family/v1/students/${kids.Diya}/diary`, { id: kids.Diya }, { token })).status).toBe(403);
    const forged = await parent(m(12), [kids.Aarav]);
    expect((await call(seenPOST, `/api/family/v1/students/${kids.Aarav}/diary/seen`, { id: kids.Aarav }, { token: forged, method: "POST", body: { entryIds } })).status).toBe(403);
  });
});

describe("rollover and tenancy", () => {
  it("next year starts with this year's bells and a draft of every timetable", async () => {
    const slots = await run((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(timetableSlots).where(eq(timetableSlots.sessionId, session.id)));
    const next = await run((tx) => createNextSession(tx, principal));
    const res = await run((tx) => copyStructure(tx, principal, { sections: true, subjects: true, assignments: true, extras: ["timetable.bells", "timetable.slots"] }));
    expect(res.extras).toEqual({ "timetable.bells": 2, "timetable.slots": slots[0].n });
    const list = await run((tx) => listSchedules(tx, S, next.id));
    expect(list.map((s) => [s.name, s.isDefault, s.periodCount])).toEqual([
      ["Senior wing", true, 5],
      ["Junior wing", false, 4],
    ]);
    expect(scheduleFor(list, classId["Class 1"])!.name).toBe("Junior wing");
    // running it again copies nothing twice
    const again = await run((tx) => copyStructure(tx, principal, { sections: true, subjects: true, assignments: true, extras: ["timetable.bells", "timetable.slots"] }));
    expect(again.extras).toEqual({ "timetable.bells": 0, "timetable.slots": 0 });
  });

  it("timetables and diaries stay inside the school", async () => {
    const mine = await run((tx) => tx.select().from(timetableSlots));
    const other = await withTenant({ schoolId: "beef0e0e-0000-4000-8000-0000000000ff" }, (tx) => tx.select().from(timetableSlots).where(eq(timetableSlots.schoolId, S)));
    expect(mine.length).toBeGreaterThan(0);
    expect(other).toHaveLength(0);
  });
});
