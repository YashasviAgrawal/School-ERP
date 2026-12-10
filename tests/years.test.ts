/**
 * Past school years in the parent app (doc, rules for session-wise data: "Apps open in the
 * current session. The admin panel and the student/parent app have a session picker to view
 * past years, read-only"). School A's child was in 7-B last year; School B's child is new.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { withSystem, withTenant } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { academicSessions, enrollments, sections } from "@/server/core/academics/schema";
import { diaryEntries } from "@/server/modules/diary/schema";
import { announcementAudiences, announcementReads, announcements } from "@/server/modules/announcements/schema";
import { studentYears, yearFor, type StudentYear } from "@/server/core/academics/years";
import { withYear, type Child } from "@/server/context/family";
import { GET as childrenGET } from "@/app/api/family/v1/me/children/route";
import { GET as resultsGET } from "@/app/api/family/v1/students/[id]/results/route";
import { GET as attendanceGET } from "@/app/api/family/v1/students/[id]/attendance/route";
import { GET as diaryGET } from "@/app/api/family/v1/students/[id]/diary/route";
import { GET as noticesGET } from "@/app/api/family/v1/students/[id]/announcements/route";
import { GET as requestsGET } from "@/app/api/family/v1/students/[id]/requests/route";
import { addDays } from "@/lib/dates";
import { call, sessionDates, TODAY, twoSchools } from "./helpers/two-schools";

const { w, SHARED, setup, cleanup, token, parentA } = twoSchools({ hex: "e9e9", code: "YEARS", prefix: "9876544" });

const now = sessionDates();
const startYear = Number(now.startDate.slice(0, 4)) - 1;
const LAST = { name: `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`, startDate: `${startYear}-04-01`, endDate: `${startYear + 1}-03-31` };
let past = "";
let pastSection = "";
let pastDiaryDay = "";
let shared = "";

beforeAll(async () => {
  await setup();
  shared = (await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, SHARED))))[0].id;
  // last year at School A: the child in 7-B, a diary post in March and a notice
  await withTenant({ schoolId: w.A.id, userId: w.A.principal }, async (tx) => {
    [{ id: past }] = await tx.insert(academicSessions).values({ schoolId: w.A.id, ...LAST, status: "closed" }).returning({ id: academicSessions.id });
    const [{ classId }] = await tx.select({ classId: sections.classId }).from(sections).where(eq(sections.id, w.A.section));
    [{ id: pastSection }] = await tx.insert(sections).values({ schoolId: w.A.id, sessionId: past, classId, name: "B" }).returning({ id: sections.id });
    await tx.insert(enrollments).values({ schoolId: w.A.id, sessionId: past, studentId: w.A.kid, sectionId: pastSection, rollNumber: 4, fromDate: LAST.startDate, toDate: LAST.endDate, status: "promoted" });
    pastDiaryDay = `${startYear + 1}-03-20`;
    for (const date of [`${startYear + 1}-02-10`, pastDiaryDay])
      await tx.insert(diaryEntries).values({ schoolId: w.A.id, sessionId: past, sectionId: pastSection, date, type: "note", body: `Last year note on ${date}`, postedBy: w.A.teacher });
    const at = new Date(`${startYear + 1}-03-01T10:30:00+05:30`);
    const [n] = await tx
      .insert(announcements)
      .values({ schoolId: w.A.id, sessionId: past, title: "Last year notice", body: "From last year.", publishedAt: at, createdAt: at, recipients: 1, sentBy: w.A.principal, senderLabel: "Principal", surface: "admin" })
      .returning({ id: announcements.id });
    await tx.insert(announcementAudiences).values({ schoolId: w.A.id, announcementId: n.id, kind: "school", targetId: null });
    await tx.insert(announcementReads).values({ schoolId: w.A.id, announcementId: n.id, userId: w.A.parent, role: "family", studentIds: [w.A.kid] });
  });
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

const years = (schoolId: string, kid: string, today = TODAY) => withTenant({ schoolId, userId: w.A.principal }, async (tx) => (await studentYears(tx, schoolId, [kid], today)).get(kid)!);

describe("the years a parent can look at", () => {
  it("this year first, then each past year the child was in, with that year's class", async () => {
    const a = await years(w.A.id, w.A.kid);
    expect(a.map((y) => [y.name, y.current, y.classLabel])).toEqual([
      [now.name, true, "7-A"],
      [LAST.name, false, "7-B"],
    ]);
    // this year is seen from today; a past year from its last day
    expect(a[0].asOf).toBe(TODAY);
    expect(a[1].asOf).toBe(LAST.endDate);
    expect(a[1].sectionId).toBe(pastSection);
    // a child new this year has only this one
    const b = await withTenant({ schoolId: w.B.id, userId: w.B.principal }, async (tx) => (await studentYears(tx, w.B.id, [w.B.kid], TODAY)).get(w.B.kid)!);
    expect(b.map((y) => y.current)).toEqual([true]);
  });

  it("a child who left mid-year is seen from the day they left; next year's session is not listed", async () => {
    const left = `${startYear}-11-15`;
    await withSystem(async (tx) => {
      await tx.update(enrollments).set({ toDate: left }).where(and(eq(enrollments.sessionId, past), eq(enrollments.studentId, w.A.kid)));
      await tx.insert(academicSessions).values({ schoolId: w.A.id, name: "next", startDate: addDays(now.endDate, 1), endDate: addDays(now.endDate, 365), status: "upcoming" });
    });
    try {
      const a = await years(w.A.id, w.A.kid);
      expect(a.map((y) => y.name)).toEqual([now.name, LAST.name]);
      expect(a[1].asOf).toBe(left);
    } finally {
      await withSystem(async (tx) => {
        await tx.update(enrollments).set({ toDate: LAST.endDate }).where(and(eq(enrollments.sessionId, past), eq(enrollments.studentId, w.A.kid)));
        await tx.delete(academicSessions).where(and(eq(academicSessions.schoolId, w.A.id), eq(academicSessions.name, "next")));
      });
    }
  });

  it("yearFor: no session means this year; one the child wasn't in is not found", async () => {
    await withTenant({ schoolId: w.A.id, userId: w.A.principal }, async (tx) => {
      expect((await yearFor(tx, w.A.id, w.A.kid, null, TODAY))?.sessionId).toBe(w.A.sessionId);
      expect((await yearFor(tx, w.A.id, w.A.kid, past, TODAY))?.classLabel).toBe("7-B");
      await expect(yearFor(tx, w.A.id, w.A.kid, w.B.sessionId, TODAY)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
    await withTenant({ schoolId: w.B.id, userId: w.B.principal }, async (tx) => {
      await expect(yearFor(tx, w.B.id, w.B.kid, past, TODAY)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });
});

describe("the year picked in the web app", () => {
  const child = async (): Promise<Child> => {
    const ys: StudentYear[] = await years(w.A.id, w.A.kid);
    return { id: w.A.kid, sessionId: w.A.sessionId, sectionId: w.A.section, classLabel: "7-A", className: "Class 7", years: ys, year: ys[0], pastYear: false, readOnly: false } as Child;
  };

  it("a past year swaps in that year's class and makes the child read-only", async () => {
    const c = withYear(await child(), `${w.A.kid}:${past}`);
    expect(c).toMatchObject({ sessionId: past, sectionId: pastSection, classLabel: "7-B", pastYear: true, readOnly: true });
    expect(c.year?.asOf).toBe(LAST.endDate);
  });

  it("ignores a year picked for another child, this year, or a session the child wasn't in", async () => {
    const c = await child();
    for (const cookie of [undefined, `${w.B.kid}:${past}`, `${w.A.kid}:${w.A.sessionId}`, `${w.A.kid}:${w.B.sessionId}`, "junk"]) {
      const out = withYear(c, cookie);
      expect(out.pastYear, cookie).toBe(false);
      expect(out.sessionId).toBe(w.A.sessionId);
    }
  });
});

describe("REST: ?session= on the parent's endpoints", () => {
  const kid = () => ({ id: w.A.kid });

  it("me/children lists each child's years for the picker", async () => {
    const res = await call(childrenGET, "/api/family/v1/me/children", {}, { token: await token({ sub: shared, srf: "family", stu: [w.A.kid, w.B.kid] }) });
    expect(res.status, res.text).toBe(200);
    const list = res.json.children as { id: string; years: { sessionId: string; name: string; current: boolean; readOnly: boolean; classLabel: string }[] }[];
    const a = list.find((c) => c.id === w.A.kid)!;
    expect(a.years.map((y) => [y.name, y.current, y.readOnly, y.classLabel])).toEqual([
      [now.name, true, false, "7-A"],
      [LAST.name, false, true, "7-B"],
    ]);
    expect(list.find((c) => c.id === w.B.kid)!.years).toHaveLength(1);
  });

  it("the diary opens on last year's last entry, read-only; a date outside that year is not served", async () => {
    const res = await call(diaryGET, `/api/family/v1/students/${w.A.kid}/diary?session=${past}`, kid(), { token: await parentA() });
    expect(res.status, res.text).toBe(200);
    expect(res.json.date).toBe(pastDiaryDay);
    expect((res.json.entries as { body: string }[]).map((e) => e.body)).toEqual([`Last year note on ${pastDiaryDay}`]);
    expect(res.json.seenAcknowledgement).toBe(false);
    expect(res.json.schoolYear).toMatchObject({ sessionId: past, readOnly: true, classLabel: "7-B" });
    // today's date is outside last year, so it falls back to the year's opening day
    const out = await call(diaryGET, `/api/family/v1/students/${w.A.kid}/diary?session=${past}&date=${TODAY}`, kid(), { token: await parentA() });
    expect(out.json.date).toBe(pastDiaryDay);
    // this year's diary is unchanged
    const now = await call(diaryGET, `/api/family/v1/students/${w.A.kid}/diary`, kid(), { token: await parentA() });
    expect(now.json.date).toBe(TODAY);
    expect((now.json.entries as { body: string }[]).map((e) => e.body)).toEqual(["Asha homework: exercise 4.1"]);
    expect(now.json.schoolYear).toMatchObject({ current: true, readOnly: false });
  });

  it("notices and requests are per year: this year by default, last year's with ?session=", async () => {
    const t = await parentA();
    const nowN = await call(noticesGET, `/api/family/v1/students/${w.A.kid}/announcements`, kid(), { token: t });
    expect((nowN.json.notices as { title: string }[]).map((n) => n.title)).toEqual(["Asha notice"]);
    const pastN = await call(noticesGET, `/api/family/v1/students/${w.A.kid}/announcements?session=${past}`, kid(), { token: t });
    expect(pastN.status, pastN.text).toBe(200);
    expect((pastN.json.notices as { title: string }[]).map((n) => n.title)).toEqual(["Last year notice"]);

    const nowR = await call(requestsGET, `/api/family/v1/students/${w.A.kid}/requests`, kid(), { token: t });
    expect((nowR.json.requests as unknown[]).length).toBe(1);
    expect((nowR.json.types as unknown[]).length).toBeGreaterThan(0);
    const pastR = await call(requestsGET, `/api/family/v1/students/${w.A.kid}/requests?session=${past}`, kid(), { token: t });
    expect(pastR.json).toMatchObject({ requests: [], types: [], schoolYear: { readOnly: true } });
  });

  it("attendance and results are seen from the year's end", async () => {
    const t = await parentA();
    const att = await call(attendanceGET, `/api/family/v1/students/${w.A.kid}/attendance?session=${past}`, kid(), { token: t });
    expect(att.status, att.text).toBe(200);
    expect(att.json.month).toBe(LAST.endDate.slice(0, 7));
    expect(att.json.schoolYear).toMatchObject({ name: LAST.name, asOf: LAST.endDate });
    const res = await call(resultsGET, `/api/family/v1/students/${w.A.kid}/results?session=${past}`, kid(), { token: t });
    expect(res.status, res.text).toBe(200);
    expect(res.json).toMatchObject({ schoolYear: { sessionId: past, readOnly: true }, exams: [], tests: [] });
    // this year's exam is not last year's
    const nowRes = await call(resultsGET, `/api/family/v1/students/${w.A.kid}/results`, kid(), { token: t });
    expect(nowRes.json.schoolYear).toMatchObject({ sessionId: w.A.sessionId, current: true });
  });

  it("a session from another school, or one the child wasn't in, is not found", async () => {
    const t = await parentA();
    for (const s of [w.B.sessionId, "6f1c1f9e-0000-4000-8000-000000000000"]) {
      const res = await call(diaryGET, `/api/family/v1/students/${w.A.kid}/diary?session=${s}`, kid(), { token: t });
      expect(res.status, res.text).toBe(404);
      expect(res.text).not.toContain("Zeta");
    }
    // School B's child was never in School A's past year
    const both = await token({ sub: shared, srf: "family", stu: [w.A.kid, w.B.kid] });
    const res = await call(noticesGET, `/api/family/v1/students/${w.B.kid}/announcements?session=${past}`, { id: w.B.kid }, { token: both });
    expect(res.status, res.text).toBe(404);
  });
});
