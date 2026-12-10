/**
 * Module 7 — academic calendar & attendance: working days, the register rules from the
 * design doc, absence alerts, approved leave, reports and the "one day, end to end" steps 1–2.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { sqlClient, type Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { schoolModules, schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { notifications } from "@/server/core/notifications/schema";
import { idempotencyKeys } from "@/server/core/http/schema";
import { userRoles } from "@/server/core/rbac/schema";
import { seedDefaultRoles } from "@/server/core/rbac/seed";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import type { AcademicActor } from "@/server/core/academics/common";
import { createSession } from "@/server/core/academics/sessions";
import { addStandardClasses, createSections, createSubjects, listClasses } from "@/server/core/academics/structure";
import { setTeacher } from "@/server/core/academics/assignments";
import { withdrawStudent } from "@/server/core/academics/enrollment";
import { emit } from "@/server/core/events/emit";
import { drainOutbox } from "./helpers/outbox";
import { setSetting } from "@/server/core/settings";
import { once } from "@/server/core/http/idempotency";
import { staff } from "@/server/core/people/schema";
import { admitStudent } from "@/server/core/people/students";
import { addStaff } from "@/server/core/people/staff";
import { createEvent, dayKinds, deleteEvent, isWeeklyOff, listEvents, updateEvent } from "@/server/core/calendar";
import { calendarEvents } from "@/server/core/calendar/schema";
import "@/server/modules/handlers";
import { observe } from "./helpers/contract";
import { NextRequest } from "next/server";
import { signAccessToken } from "@/server/core/identity/tokens";
import { GET as registerGET, PUT as registerPUT } from "@/app/api/teacher/v1/sections/[id]/attendance/[date]/route";
import { GET as childAttendanceGET } from "@/app/api/family/v1/students/[id]/attendance/route";
import { attendanceRecords } from "@/server/modules/attendance/schema";
import {
  attendanceTotals,
  dayOverview,
  defaulters,
  getRegister,
  saveRegister,
  sectionMonth,
  studentMonth,
  todayForSections,
  type AttendanceActor,
} from "@/server/modules/attendance/service";

const S = "beef0e0e-0000-4000-8000-0000000000c3";
const PREFIX = "9876534";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
const TZ = "Asia/Kolkata";
const TODAY = "2026-12-08"; // a Tuesday

let principal: AcademicActor;
let sessionId: string;
const sec: Record<string, string> = {};
const kids: Record<string, string> = {};
const users_: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: principal.userId }, fn);
const asUser = async (userId: string, name: string): Promise<AttendanceActor> => ({
  schoolId: S,
  userId,
  name,
  timeZone: TZ,
  surface: "teacher",
  perms: await withTenant({ schoolId: S, userId }, (tx) => loadPermissionSet(tx, S, userId, sessionId)),
});
const entries = (absent: string[] = [], other: Record<string, "late" | "leave"> = {}) =>
  Object.values(kids).map((id) => ({ studentId: id, status: absent.includes(id) ? ("absent" as const) : (other[id] ?? ("present" as const)) }));

/** The app drains the outbox by itself after each commit; wait until this school's events are all handled. */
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

async function cleanup() {
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(eq(auditLogs.schoolId, S));
    await tx.delete(outboxEvents).where(eq(outboxEvents.schoolId, S));
    await tx.delete(schools).where(eq(schools.id, S));
    await tx.delete(idempotencyKeys).where(like(idempotencyKeys.route, "test.%"));
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T04:00:00Z")); // 9:30 am in Lucknow
  await cleanup();
  await withSystem(async (tx) => {
    await tx.insert(schools).values({ id: S, code: "ATT-T", name: "Attendance Test School", timeZone: TZ });
    await tx.insert(schoolModules).values(["attendance", "calendar"].map((moduleKey) => ({ schoolId: S, moduleKey, enabled: true })));
  });
  const [p] = await withSystem((tx) => tx.insert(users).values({ mobile: m(0), name: "Pia Principal" }).returning());
  principal = { schoolId: S, userId: p.id, name: p.name };
  await withTenant({ schoolId: S }, async (tx) => {
    const r = await seedDefaultRoles(tx, S);
    await tx.insert(staff).values({ schoolId: S, userId: p.id, employeeNo: "EMP001", designation: "Principal" });
    await tx.insert(userRoles).values({ schoolId: S, userId: p.id, roleId: r.principal });
  });
  await run(async (tx) => {
    sessionId = (await createSession(tx, principal, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" })).id;
    await addStandardClasses(tx, principal, ["Class 7"]);
    const c7 = (await listClasses(tx, S)).find((c) => c.name === "Class 7")!;
    await createSections(tx, principal, sessionId, c7.id, ["A", "B"]);
    await createSubjects(tx, principal, sessionId, c7.id, [{ name: "Mathematics", color: "#2563eb" }]);
  });
  const rows = await run((tx) => tx.execute<{ id: string; label: string }>(sql`select s.id, c.short_name || '-' || s.name as label from sections s join classes c on c.id = s.class_id where s.school_id = ${S}`));
  for (const r of rows) sec[r.label] = r.id;
  // 7-B: four children; Riya and Kabir are the two who'll be absent (doc: "two students are absent").
  await run(async (tx) => {
    for (const [i, name] of ["Aarav", "Kabir", "Riya", "Zoya"].entries()) {
      const res = await admitStudent(tx, principal, {
        firstName: name,
        lastName: "Test",
        sectionId: sec["7-B"],
        admissionDate: "2026-04-01",
        guardians: [{ relation: "father", name: `${name}'s Father`, mobile: m(10 + i) }],
      }, { silent: true });
      kids[name] = res.student.id;
    }
    // Class teacher of 7-B and a Maths (subject) teacher who isn't its class teacher.
    const ct = await addStaff(tx, principal, { name: "Neha Class", mobile: m(1), designation: "Teacher" });
    const st = await addStaff(tx, principal, { name: "Sam Subject", mobile: m(2), designation: "Teacher" });
    users_.ct = ct.userId;
    users_.st = st.userId;
    await setTeacher(tx, principal, { sectionId: sec["7-B"], subjectId: null, staffId: ct.staff.id });
    const [math] = await tx.execute<{ id: string }>(sql`select id from subjects where school_id = ${S} and name = 'Mathematics'`);
    await setTeacher(tx, principal, { sectionId: sec["7-B"], subjectId: math.id, staffId: st.staff.id });
  });
  await settle();
  await withSystem((tx) => tx.delete(notifications).where(eq(notifications.schoolId, S)));
  // The children were admitted on 1 April, but enrollments start the day the office places them.
  await run((tx) => tx.execute(sql`update enrollments set from_date = '2026-04-01' where school_id = ${S}`));
});

afterAll(async () => {
  vi.useRealTimers();
  await cleanup();
  await sqlClient.end();
});

describe("academic calendar", () => {
  it("knows weekly offs: Sundays, and 2nd & 4th Saturdays when the school says so", () => {
    expect(isWeeklyOff("2026-12-06", "sun")).toBe(true); // Sunday
    expect(isWeeklyOff("2026-12-12", "sun")).toBe(false); // 2nd Saturday
    expect(isWeeklyOff("2026-12-12", "sun_2_4_sat")).toBe(true);
    expect(isWeeklyOff("2026-12-05", "sun_2_4_sat")).toBe(false); // 1st Saturday
    expect(isWeeklyOff("2026-12-26", "sun_2_4_sat")).toBe(true); // 4th Saturday
    expect(isWeeklyOff("2026-12-05", "sun_sat")).toBe(true);
  });

  it("adds a holiday that blocks the day, raises HolidayAdded and can tell everyone", async () => {
    const res = await run((tx) => createEvent(tx, principal, { type: "holiday", title: "Christmas", startDate: "2026-12-25", endDate: "2026-12-26", notify: true }));
    expect(res.told).toBeGreaterThan(4); // four families + staff
    const events = await withSystem((tx) => tx.select().from(outboxEvents).where(and(eq(outboxEvents.schoolId, S), eq(outboxEvents.name, "HolidayAdded"))));
    expect(events).toHaveLength(1);
    const kinds = await run((tx) => dayKinds(tx, S, "2026-12-24", "2026-12-27", { sectionId: sec["7-B"] }));
    expect([...kinds.values()].map((d) => d.kind)).toEqual(["working", "holiday", "holiday", "weekly_off"]);
    expect(kinds.get("2026-12-25")!.title).toBe("Christmas");
  });

  it("a holiday for some classes only applies to them", async () => {
    await run((tx) => createEvent(tx, principal, { type: "holiday", title: "7-A excursion day", startDate: "2026-12-17", sectionIds: [sec["7-A"]] }));
    const forA = await run((tx) => dayKinds(tx, S, "2026-12-17", "2026-12-17", { sectionId: sec["7-A"] }));
    const forB = await run((tx) => dayKinds(tx, S, "2026-12-17", "2026-12-17", { sectionId: sec["7-B"] }));
    expect(forA.get("2026-12-17")!.kind).toBe("holiday");
    expect(forB.get("2026-12-17")!.kind).toBe("working");
    // a parent of 7-B doesn't see 7-A's item; the office sees everything
    const b = await run((tx) => listEvents(tx, S, sessionId, { from: "2026-12-01", to: "2026-12-31", sections: [sec["7-B"]] }));
    const all = await run((tx) => listEvents(tx, S, sessionId, { from: "2026-12-01", to: "2026-12-31", sections: "all" }));
    expect(b.map((e) => e.title)).toEqual(["Christmas"]);
    expect(all.map((e) => [e.title, e.audienceLabel])).toEqual([
      ["7-A excursion day", "7-A"],
      ["Christmas", "Whole school"],
    ]);
  });

  it("refuses dates outside the session and end-before-start", async () => {
    await expect(run((tx) => createEvent(tx, principal, { type: "event", title: "Too early", startDate: "2026-03-10" }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(run((tx) => createEvent(tx, principal, { type: "event", title: "Backwards", startDate: "2026-12-10", endDate: "2026-12-09" }))).rejects.toThrow(/end date/);
  });

  it("edits and removes office items; tests placed by the Tests module are read-only here", async () => {
    const { id } = await run((tx) => createEvent(tx, principal, { type: "ptm", title: "PTM", startDate: "2026-12-19", startTime: "10:00", endTime: "13:00" }));
    await run((tx) => updateEvent(tx, principal, id, { type: "ptm", title: "PTM — Term 1", startDate: "2026-12-19", startTime: "09:30" }));
    let list = await run((tx) => listEvents(tx, S, sessionId, { from: "2026-12-19", to: "2026-12-19", sections: "all" }));
    expect(list.map((e) => [e.title, e.startTime])).toEqual([["PTM — Term 1", "09:30"]]);
    await run((tx) => deleteEvent(tx, principal, id));

    // TestScheduled → the test shows on that section's calendar (the calendar never reads Tests' tables)
    await run((tx) => emit(tx, S, "TestScheduled", { assessmentId: "test-ut1", sectionId: sec["7-B"], date: "2026-12-15", title: "Maths Unit Test 2" }));
    await settle();
    list = await run((tx) => listEvents(tx, S, sessionId, { from: "2026-12-15", to: "2026-12-15", sections: [sec["7-B"]] }));
    expect(list).toMatchObject([{ type: "test", title: "Maths Unit Test 2", editable: false }]);
    await expect(run((tx) => deleteEvent(tx, principal, list[0].id))).rejects.toThrow(/Tests/);
    const audit = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), like(auditLogs.action, "calendar.%"))));
    expect(audit.map((a) => a.action).sort()).toEqual(["calendar.added", "calendar.added", "calendar.added", "calendar.removed", "calendar.updated"]);
  });
});

describe("marking attendance", () => {
  it("opens with everyone Present, only for the class teacher to mark", async () => {
    const ct = await asUser(users_.ct, "Neha Class");
    const reg = await run((tx) => getRegister(tx, ct, sec["7-B"], TODAY));
    expect(reg.students.map((s) => s.status)).toEqual(["present", "present", "present", "present"]);
    expect(reg.window).toMatchObject({ canSave: true, mode: "first" });
    expect(reg.marked).toBeNull();
    // the Maths teacher can look but not mark; the home card is only the class teacher's
    const st = await asUser(users_.st, "Sam Subject");
    const view = await run((tx) => getRegister(tx, st, sec["7-B"], TODAY));
    expect(view.window.canSave).toBe(false);
    await expect(run((tx) => saveRegister(tx, st, { sectionId: sec["7-B"], date: TODAY, entries: entries() }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(st.perms.sections("attendance.mark")).toEqual([]);
    expect(ct.perms.sections("attendance.mark")).toEqual([sec["7-B"]]);
    const home = await run((tx) => todayForSections(tx, S, ct.perms.sections("attendance.mark") as string[], TODAY));
    expect(home).toMatchObject([{ label: "7-B", day: { kind: "working" }, done: null }]);
  });

  it("one day, end to end — steps 1–2: two absent, both families alerted the same day", async () => {
    const ct = await asUser(users_.ct, "Neha Class");
    const res = await run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date: TODAY, entries: entries([kids.Kabir, kids.Riya]) }));
    expect(res).toMatchObject({ counts: { present: 2, absent: 2, late: 0, leave: 0 }, total: 4, alerted: 2, mode: "first" });
    await settle();
    const inbox = await withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.schoolId, S), eq(notifications.type, "attendance.absent"))));
    expect(inbox.map((n) => n.title).sort()).toEqual(["Kabir is marked absent today", "Riya is marked absent today"]);
    expect(inbox.every((n) => n.audience === "family" && n.studentId)).toBe(true);
    const home = await run((tx) => todayForSections(tx, S, [sec["7-B"]], TODAY));
    expect(home[0].done).toMatchObject({ present: 2, absent: 2 });
    // the first register of the day is ordinary work — nothing in the audit log
    const audit = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), like(auditLogs.action, "attendance.%"))));
    expect(audit).toHaveLength(0);
  });

  it("a same-day correction is audited, never alerts twice, and tells the family it was a mistake", async () => {
    const ct = await asUser(users_.ct, "Neha Class");
    // Riya was actually there; Kabir is still absent; Zoya came late
    const res = await run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date: TODAY, entries: entries([kids.Kabir], { [kids.Zoya]: "late" }) }));
    expect(res).toMatchObject({ counts: { present: 2, absent: 1, late: 1 }, alerted: 0, withdrawn: 1, changed: 2, mode: "edit" });
    await settle();
    const inbox = await withSystem((tx) => tx.select().from(notifications).where(eq(notifications.schoolId, S)));
    expect(inbox.filter((n) => n.type === "attendance.absent")).toHaveLength(2);
    expect(inbox.filter((n) => n.type === "attendance.corrected").map((n) => n.title)).toEqual(["Correction: Riya is in school today"]);
    const [a] = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), eq(auditLogs.action, "attendance.edited"))));
    expect(a.summary).toContain("Riya Test absent → present");
    expect(a.summary).toContain("Zoya Test present → late");
  });

  it("when the school says so, teachers can't change a submitted register", async () => {
    await run((tx) => setSetting(tx, S, "attendance.teacherCanEditUntil", "never"));
    const ct = await asUser(users_.ct, "Neha Class");
    await expect(run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date: TODAY, entries: entries() }))).rejects.toMatchObject({ code: "ATTENDANCE_LOCKED" });
    await run((tx) => setSetting(tx, S, "attendance.teacherCanEditUntil", "end_of_day"));
  });

  it("blocks holidays, weekly offs and future days", async () => {
    const ct = await asUser(users_.ct, "Neha Class");
    for (const [date, why] of [
      ["2026-12-25", /Christmas/],
      ["2026-12-06", /Sunday/],
      ["2026-12-09", /on the day itself/],
    ] as const) {
      const reg = await run((tx) => getRegister(tx, ct, sec["7-B"], date));
      expect(reg.window.canSave).toBe(false);
      expect(reg.window.reason).toMatch(why);
      await expect(run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date, entries: entries() }))).rejects.toMatchObject({ code: "ATTENDANCE_LOCKED" });
    }
  });

  it("yesterday's register can still be sent late; older days are the office's, and audited", async () => {
    const ct = await asUser(users_.ct, "Neha Class");
    const late = await run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date: "2026-12-07", entries: entries([kids.Aarav]) }));
    expect(late).toMatchObject({ mode: "late", alerted: 0 }); // not "absent today" a day later
    await expect(run((tx) => saveRegister(tx, ct, { sectionId: sec["7-B"], date: "2026-12-04", entries: entries() }))).rejects.toThrow(/office/);

    const office = { ...(await asUser(principal.userId, principal.name)), surface: "admin" as const };
    const res = await run((tx) => saveRegister(tx, office, { sectionId: sec["7-B"], date: "2026-12-04", entries: entries([kids.Zoya]), reason: "Register found in the staff room" }));
    expect(res.mode).toBe("past_edit");
    const logs = await withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), inArray(auditLogs.action, ["attendance.marked_late", "attendance.past_edited"]))));
    expect(logs.map((l) => [l.action, l.reason ?? null])).toEqual(
      expect.arrayContaining([
        ["attendance.marked_late", null],
        ["attendance.past_edited", "Register found in the staff room"],
      ]),
    );
  });

  it("a phone retrying the same submission saves once (idempotency key)", async () => {
    const office = { ...(await asUser(principal.userId, principal.name)), surface: "admin" as const };
    const first = await run((tx) => once(tx, principal.userId, "test.attendance", "retry-key-0001", () => saveRegister(tx, office, { sectionId: sec["7-B"], date: "2026-12-03", entries: entries() })));
    const again = await run((tx) => once(tx, principal.userId, "test.attendance", "retry-key-0001", () => saveRegister(tx, office, { sectionId: sec["7-B"], date: "2026-12-03", entries: entries([kids.Aarav]) })));
    expect(again).toEqual(first);
    const rec = await run((tx) => tx.select().from(attendanceRecords).where(and(eq(attendanceRecords.studentId, kids.Aarav), eq(attendanceRecords.date, "2026-12-03"))));
    expect(rec[0].status).toBe("present");
  });

  it("someone who isn't in the class that day can't be sent; leavers drop off the next day", async () => {
    const office = { ...(await asUser(principal.userId, principal.name)), surface: "admin" as const };
    await expect(
      run((tx) => saveRegister(tx, office, { sectionId: sec["7-A"], date: "2026-12-02", entries: [{ studentId: kids.Aarav, status: "present" }] })),
    ).rejects.toThrow(/isn't in this class/);
  });
});

describe("approved leave (LeaveApproved)", () => {
  it("turns today's Absent into Leave and pre-fills tomorrow — doc steps 3–4", async () => {
    await run((tx) => emit(tx, S, "LeaveApproved", { requestId: "req-1", studentId: kids.Kabir, fromDate: TODAY, toDate: "2026-12-09" }));
    await settle();
    const ct = await asUser(users_.ct, "Neha Class");
    const today = await run((tx) => getRegister(tx, ct, sec["7-B"], TODAY));
    expect(today.students.find((s) => s.id === kids.Kabir)).toMatchObject({ status: "leave", approvedLeave: true });
    expect(today.marked!.counts).toMatchObject({ absent: 0, leave: 1 });
    // tomorrow opens with Kabir on Leave
    vi.setSystemTime(new Date("2026-12-09T04:00:00Z"));
    const tomorrow = await run((tx) => getRegister(tx, ct, sec["7-B"], "2026-12-09"));
    expect(tomorrow.students.find((s) => s.id === kids.Kabir)).toMatchObject({ status: "leave", approvedLeave: true });
    expect(tomorrow.students.filter((s) => s.status === "present")).toHaveLength(3);
    vi.setSystemTime(new Date("2026-12-08T04:00:00Z"));
  });
});

describe("reports", () => {
  it("totals leave out holidays declared later, and unmarked days", async () => {
    // 3 Dec: all present · 4 Dec: Zoya absent · 7 Dec: Aarav absent · 8 Dec: Kabir leave, Zoya late
    let t = await run((tx) => attendanceTotals(tx, S, { sessionId, studentIds: [kids.Aarav, kids.Zoya] }));
    expect(t.get(kids.Aarav)).toMatchObject({ present: 3, absent: 1, days: 4, percent: 75 });
    expect(t.get(kids.Zoya)).toMatchObject({ present: 2, absent: 1, late: 1, percent: 75 });
    // the 4th is declared a holiday after the fact (rain): it drops out
    await run((tx) => createEvent(tx, principal, { type: "holiday", title: "Rain holiday", startDate: "2026-12-04" }));
    t = await run((tx) => attendanceTotals(tx, S, { sessionId, studentIds: [kids.Zoya] }));
    expect(t.get(kids.Zoya)).toMatchObject({ present: 2, absent: 0, late: 1, days: 3, percent: 100 });
  });

  it("the office's day view, the month register, a child's month and defaulters", async () => {
    const ov = await run((tx) => dayOverview(tx, S, { id: sessionId, startDate: "2026-04-01", endDate: "2027-03-31" }, TODAY));
    expect(ov.summary).toMatchObject({ sections: 1, marked: 1, counts: { present: 2, absent: 0, late: 1, leave: 1 }, percent: 75 });
    expect(ov.rows.find((r) => r.label === "7-B")).toMatchObject({ classTeacher: "Neha Class", strength: 4, marked: { markedBy: "Neha Class", edited: true } });
    expect(ov.rows.find((r) => r.label === "7-A")).toMatchObject({ strength: 0, marked: null });

    const reg = await run((tx) => sectionMonth(tx, S, sec["7-B"], "2026-12", TODAY));
    expect(reg.days).toHaveLength(31);
    expect(reg.students.find((s) => s.id === kids.Aarav)!.counts).toMatchObject({ present: 2, absent: 1 }); // the 4th is now a holiday
    expect(reg.dayCounts.get("2026-12-07")).toMatchObject({ present: 3, absent: 1 });

    const month = await run((tx) => studentMonth(tx, S, kids.Kabir, "2026-12", TODAY));
    const byDate = new Map(month.days.map((d) => [d.date, d]));
    expect(byDate.get("2026-12-06")).toMatchObject({ kind: "weekly_off", status: null });
    expect(byDate.get("2026-12-04")).toMatchObject({ kind: "holiday", title: "Rain holiday" });
    expect(byDate.get(TODAY)).toMatchObject({ status: "leave", approvedLeave: true });
    expect(byDate.get("2026-12-09")).toMatchObject({ status: "leave", future: true }); // pre-filled, not counted yet
    expect(byDate.get("2026-12-25")).toMatchObject({ kind: "holiday", title: "Christmas" });
    expect(month.counts).toMatchObject({ present: 2, leave: 1 });

    // Aarav was absent once and Kabir on leave once, out of three counted days (the 4th is a holiday now)
    const low = await run((tx) => defaulters(tx, S, sessionId, { below: 80 }));
    expect(low.rows.map((r) => [r.name, r.percent, r.classLabel]).sort()).toEqual([
      ["Aarav Test", 66.7, "7-B"],
      ["Kabir Test", 66.7, "7-B"],
    ]);
  });

  it("a student who leaves drops off the register from the day after", async () => {
    await run((tx) => withdrawStudent(tx, principal, { studentId: kids.Zoya, date: TODAY, reason: "Family moved to Pune" }));
    const ct = await asUser(users_.ct, "Neha Class");
    const tomorrow = await run((tx) => getRegister(tx, ct, sec["7-B"], "2026-12-09"));
    expect(tomorrow.students.map((s) => s.firstName)).not.toContain("Zoya");
  });

  it("calendar rows stay inside the school", async () => {
    const other = await withSystem((tx) => tx.select({ n: sql<number>`count(*)::int` }).from(calendarEvents).where(eq(calendarEvents.schoolId, S)));
    const seen = await withTenant({ schoolId: "beef0e0e-0000-4000-8000-0000000000ff" }, (tx) => tx.select().from(calendarEvents).where(eq(calendarEvents.schoolId, S)));
    expect(other[0].n).toBeGreaterThan(0);
    expect(seen).toHaveLength(0);
  });
});

describe("REST API for the apps", () => {
  const call = async (
    handler: (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>,
    url: string,
    params: Record<string, string>,
    init: { token?: string; method?: string; body?: unknown; key?: string } = {},
  ) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    if (init.key) headers["idempotency-key"] = init.key;
    const res = await handler(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }), {
      params: Promise.resolve(params),
    });
    const json = await res.json();
    observe(init.method ?? "GET", url, res.status, json, res.headers.get("content-type"));
    return { status: res.status, json };
  };
  const teacherToken = (userId: string) => signAccessToken({ sub: userId, srf: "teacher", cid: "test-app", did: "test-device", sch: S });

  it("the teacher app reads and saves a register; a retry with the same key saves once", async () => {
    const token = await teacherToken(users_.ct);
    const url = `/api/teacher/v1/sections/${sec["7-B"]}/attendance/${TODAY}`;
    const params = { id: sec["7-B"], date: TODAY };
    const got = await call(registerGET, url, params, { token });
    expect(got.status).toBe(200);
    expect(got.json.window).toMatchObject({ canSave: true, mode: "edit" });
    expect(got.json.marked.markedAt).toMatch(/^2026-12-08T/);
    const body = { entries: got.json.students.map((s: { id: string; firstName: string; status: string }) => ({ studentId: s.id, status: s.firstName === "Riya" ? "late" : s.status })) };
    const audited = () => withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), like(auditLogs.action, "attendance.%"))));
    const before = (await audited()).length;
    const first = await call(registerPUT, url, params, { token, method: "PUT", body, key: "rest-key-000001" });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ changed: 1, mode: "edit" });
    // the phone didn't hear back and sends the same submission again
    const again = await call(registerPUT, url, params, { token, method: "PUT", body, key: "rest-key-000001" });
    expect(again.json).toEqual(first.json);
    expect((await audited()).length).toBe(before + 1);
  });

  it("a subject teacher can read the register but not save it; no token is 401", async () => {
    const token = await teacherToken(users_.st);
    const url = `/api/teacher/v1/sections/${sec["7-B"]}/attendance/${TODAY}`;
    const params = { id: sec["7-B"], date: TODAY };
    const got = await call(registerGET, url, params, { token });
    expect(got.status).toBe(200);
    expect(got.json.window.canSave).toBe(false);
    const put = await call(registerPUT, url, params, { token, method: "PUT", body: { entries: [] } });
    expect(put.status).toBe(403);
    expect((await call(registerGET, url, params)).status).toBe(401);
    expect((await call(registerGET, url, { id: "nope", date: TODAY }, { token })).status).toBe(404);
  });

  it("the parent app gets a child's month — only for children in the token", async () => {
    const [father] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, m(10))));
    const token = await signAccessToken({ sub: father.id, srf: "family", cid: "test-app", did: "test-device", stu: [kids.Aarav] });
    const ok = await call(childAttendanceGET, `/api/family/v1/students/${kids.Aarav}/attendance?month=2026-12`, { id: kids.Aarav }, { token });
    expect(ok.status).toBe(200);
    expect(ok.json.days).toHaveLength(31);
    expect(ok.json.days.find((d: { date: string }) => d.date === "2026-12-07")).toMatchObject({ status: "absent" });
    expect(ok.json.year).toMatchObject({ absent: 1 });
    const other = await call(childAttendanceGET, `/api/family/v1/students/${kids.Kabir}/attendance`, { id: kids.Kabir }, { token });
    expect(other.status).toBe(403);
    // a token that lists a child this parent isn't linked to is refused too
    const forged = await signAccessToken({ sub: father.id, srf: "family", cid: "test-app", did: "test-device", stu: [kids.Kabir] });
    expect((await call(childAttendanceGET, `/api/family/v1/students/${kids.Kabir}/attendance`, { id: kids.Kabir }, { token: forged })).status).toBe(403);
  });
});
