/**
 * Module 9 — class tests, term exams with date sheets, the marks pipeline (draft → submit →
 * check → publish), corrections after publishing, grading, analysis and report cards.
 * Acceptance: a half-yearly exam goes from date sheet → marks entry → publish → parent
 * report card.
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
import { drainOutbox } from "./helpers/outbox";
import { setSetting } from "@/server/core/settings";
import { staff } from "@/server/core/people/schema";
import { admitStudent } from "@/server/core/people/students";
import { addStaff } from "@/server/core/people/staff";
import { calendarEvents } from "@/server/core/calendar/schema";
import "@/server/modules/handlers";
import { observe } from "./helpers/contract";
import { NextRequest } from "next/server";
import { signAccessToken } from "@/server/core/identity/tokens";
import { assessments } from "@/server/modules/assessments/schema";
import { getScale, saveScale, type MarksActor } from "@/server/modules/assessments/common";
import { createTest, deleteTest, updateTest } from "@/server/modules/assessments/tests";
import { deleteExam, publishDateSheet, saveDateSheet, saveExam } from "@/server/modules/assessments/exams";
import { marksSheet, publishExamResults, publishReadiness, publishTest, saveMarks, sendBack, submitSheet, verifySheet, type MarkEntry } from "@/server/modules/assessments/marks";
import { examAnalysis, examProgress, reportCardData, studentResults, teacherSheets } from "@/server/modules/assessments/results";
import { reportCardPdf } from "@/server/modules/assessments/download";
import { gradeFor } from "@/lib/grades";
import { GET as listGET } from "@/app/api/teacher/v1/assessments/route";
import { GET as sheetGET } from "@/app/api/teacher/v1/assessments/[id]/route";
import { PUT as marksPUT } from "@/app/api/teacher/v1/assessments/[id]/marks/route";
import { POST as submitPOST } from "@/app/api/teacher/v1/assessments/[id]/submit/route";
import { POST as publishPOST } from "@/app/api/admin/v1/exams/[id]/results/publish/route";
import { GET as resultsGET } from "@/app/api/family/v1/students/[id]/results/route";
import { GET as cardGET } from "@/app/api/family/v1/students/[id]/reportcards/[examId]/route";

const S = "beef0e0e-0000-4000-8000-0000000000c5";
const PREFIX = "9876536";
const m = (n: number) => `${PREFIX}${String(n).padStart(3, "0")}`;
const TZ = "Asia/Kolkata";
const TODAY = "2026-12-08";

let principal: AcademicActor;
let sessionId: string;
let class7: string;
const sec: Record<string, string> = {};
const sub: Record<string, string> = {};
const kids: Record<string, string> = {};
const people: Record<string, string> = {};
const ids: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: principal.userId }, fn);
const actor = async (who: "neha" | "sam" | "ravi" | "principal", surface: "teacher" | "admin" = "teacher"): Promise<MarksActor> => {
  const userId = who === "principal" ? principal.userId : people[who];
  return {
    schoolId: S,
    userId,
    name: { neha: "Neha Sharma", sam: "Sam Iyer", ravi: "Ravi Kumar", principal: "Pia Principal" }[who],
    timeZone: TZ,
    surface: who === "principal" ? "admin" : surface,
    perms: await withTenant({ schoolId: S, userId }, (tx) => loadPermissionSet(tx, S, userId, sessionId)),
  };
};
const entries = (list: Record<string, number | "AB" | "EX" | null>): MarkEntry[] =>
  Object.entries(list).map(([k, v]) => ({ studentId: kids[k], value: typeof v === "number" ? v : null, flag: v === "AB" || v === "EX" ? v : null }));
const sheetFor = (examId: string, section: string, subject: string) =>
  run(async (tx) => {
    const [a] = await tx.select().from(assessments).where(and(eq(assessments.examId, examId), eq(assessments.sectionId, sec[section]), eq(assessments.subjectId, sub[subject])));
    return a;
  });
const inbox = (type: string) => withSystem((tx) => tx.select().from(notifications).where(and(eq(notifications.schoolId, S), eq(notifications.type, type))));
const audits = (prefix: string) => withSystem((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.schoolId, S), like(auditLogs.action, `${prefix}%`))));
const calendar = () => run((tx) => tx.select().from(calendarEvents).where(eq(calendarEvents.schoolId, S)));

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
    await tx.delete(users).where(like(users.mobile, `${PREFIX}%`));
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T06:30:00Z")); // noon in Lucknow
  await cleanup();
  await withSystem(async (tx) => {
    await tx.insert(schools).values({ id: S, code: "EXM-T", name: "Exam Test School", timeZone: TZ, status: "active" });
    await tx.insert(schoolModules).values(["attendance", "calendar", "tests", "exams", "marks"].map((moduleKey) => ({ schoolId: S, moduleKey, enabled: true })));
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
    class7 = (await listClasses(tx, S)).find((c) => c.name === "Class 7")!.id;
    await createSections(tx, principal, sessionId, class7, ["A", "B"]);
    await createSubjects(tx, principal, sessionId, class7, [
      { name: "Mathematics", color: "#2563eb" },
      { name: "English", color: "#db2777" },
      { name: "Science", color: "#16a34a" },
    ]);
  });
  for (const r of await run((tx) => tx.execute<{ id: string; label: string }>(sql`select s.id, '7-' || s.name as label from sections s where s.school_id = ${S}`))) sec[r.label] = r.id;
  for (const r of await run((tx) => tx.execute<{ id: string; name: string }>(sql`select id, name from subjects where school_id = ${S}`))) sub[r.name] = r.id;
  await run(async (tx) => {
    const admit = async (first: string, section: string, mobiles: [string, "father" | "mother"][]) =>
      (await admitStudent(tx, principal, { firstName: first, lastName: "Test", sectionId: sec[section], admissionDate: "2026-04-01", guardians: mobiles.map(([mobile, relation]) => ({ mobile, relation, name: `${first}'s ${relation}` })) }, { silent: true })).student.id;
    kids.Aarav = await admit("Aarav", "7-B", [
      [m(10), "father"],
      [m(11), "mother"],
    ]);
    kids.Kabir = await admit("Kabir", "7-B", [[m(12), "father"]]);
    kids.Riya = await admit("Riya", "7-B", [[m(13), "father"]]);
    kids.Diya = await admit("Diya", "7-A", [[m(14), "father"]]);
    for (const [k, name, mobile] of [
      ["neha", "Neha Sharma", m(1)],
      ["sam", "Sam Iyer", m(2)],
      ["ravi", "Ravi Kumar", m(3)],
    ] as const) {
      const r = await addStaff(tx, principal, { name, mobile, designation: "Teacher" });
      people[k] = r.userId;
      people[`${k}Staff`] = r.staff.id;
    }
    await setTeacher(tx, principal, { sectionId: sec["7-B"], subjectId: null, staffId: people.nehaStaff });
    for (const s of ["7-A", "7-B"]) {
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.Mathematics, staffId: people.nehaStaff });
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.English, staffId: people.samStaff });
      await setTeacher(tx, principal, { sectionId: sec[s], subjectId: sub.Science, staffId: people.raviStaff });
    }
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

describe("grading scale", () => {
  it("starts from the report-card format's scale and can be edited or reset", async () => {
    const cbse = await run((tx) => getScale(tx, S));
    expect(cbse).toMatchObject({ name: "CBSE 8-point scale", custom: false });
    expect([91, 90.9, 33, 32.9].map((p) => gradeFor(cbse.bands, p)?.grade)).toEqual(["A1", "A2", "D", "E"]);
    const p = { schoolId: S, userId: principal.userId, name: "Pia Principal" };
    await expect(run((tx) => saveScale(tx, p, { name: "Ours", bands: [{ min: 50, grade: "Pass" }] }))).rejects.toThrow(/lowest grade must start at 0%/);
    await expect(
      run((tx) =>
        saveScale(tx, p, {
          name: "Ours",
          bands: [
            { min: 0, grade: "B" },
            { min: 60, grade: "b" },
          ],
        }),
      ),
    ).rejects.toThrow(/listed twice/);
    const saved = await run((tx) =>
      saveScale(tx, p, {
        name: "Ours",
        bands: [
          { min: 0, grade: "C" },
          { min: 75, grade: "A" },
          { min: 50, grade: "B" },
        ],
      }),
    );
    expect(saved.bands.map((b) => b.grade)).toEqual(["A", "B", "C"]);
    expect((await run((tx) => saveScale(tx, p, null))).name).toBe("CBSE 8-point scale");
    expect((await audits("marks.scale")).map((a) => a.action).sort()).toEqual(["marks.scale_reset", "marks.scale_saved"]);
  });
});

describe("class tests", () => {
  it("a teacher creates a test for their own subject; it goes on the class calendar", async () => {
    const sam = await actor("sam");
    ids.ut3 = (await run((tx) => createTest(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, title: "Unit Test 3", date: "2026-12-05", maxMarks: 20, passingMarks: 7, syllabus: "Chapters 5-6" }, TODAY))).id;
    await expect(run((tx) => createTest(tx, sam, { sectionId: sec["7-B"], subjectId: sub.Mathematics, title: "Sneaky", date: TODAY, maxMarks: 20 }, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    // a class teacher may test any subject in their class, but not in another class
    const neha = await actor("neha");
    ids.sciQuiz = (await run((tx) => createTest(tx, neha, { sectionId: sec["7-B"], subjectId: sub.Science, title: "Science quiz", date: "2026-12-14", maxMarks: 10 }, TODAY))).id;
    await expect(run((tx) => createTest(tx, neha, { sectionId: sec["7-A"], subjectId: sub.Science, title: "Quiz", date: TODAY, maxMarks: 10 }, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(run((tx) => createTest(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, title: "Late", date: "2026-09-01", maxMarks: 20 }, TODAY))).rejects.toThrow(/up to 60 days/);
    await expect(run((tx) => createTest(tx, sam, { sectionId: sec["7-B"], subjectId: sub.English, title: "Odd", date: TODAY, maxMarks: 20, passingMarks: 25 }, TODAY))).rejects.toThrow(/Passing marks/);
    await settle();
    const items = await calendar();
    expect(items.map((c) => [c.type, c.title, c.startDate, c.sectionIds]).sort()).toEqual([
      ["test", "English: Unit Test 3", "2026-12-05", [sec["7-B"]]],
      ["test", "Science: Science quiz", "2026-12-14", [sec["7-B"]]],
    ]);
  });

  it("moving a test moves it on the calendar; deleting it takes it off", async () => {
    const neha = await actor("neha");
    await run((tx) => updateTest(tx, neha, ids.sciQuiz, { sectionId: sec["7-B"], subjectId: sub.Science, title: "Science quiz", date: "2026-12-16", maxMarks: 10 }, TODAY));
    await settle();
    expect((await calendar()).find((c) => c.title.startsWith("Science"))!.startDate).toBe("2026-12-16");
    // marks can't go in before the day of the test
    await expect(run((tx) => saveMarks(tx, neha, ids.sciQuiz, entries({ Aarav: 8 }), TODAY))).rejects.toThrow(/from 16 December/);
    await run((tx) => deleteTest(tx, neha, ids.sciQuiz));
    await settle();
    expect((await calendar()).map((c) => c.title)).toEqual(["English: Unit Test 3"]);
  });

  it("marks entry: out of range, AB/EX, decimals, outsiders and the complete-before-submit rule", async () => {
    const sam = await actor("sam");
    const save = (list: Record<string, number | "AB" | "EX" | null>) => run((tx) => saveMarks(tx, sam, ids.ut3, entries(list), TODAY));
    await expect(save({ Aarav: 21 })).rejects.toThrow(/Aarav Test: 21 is more than the maximum \(20\)/);
    await expect(save({ Aarav: 17.555 })).rejects.toThrow(/two decimal places/);
    await expect(run((tx) => saveMarks(tx, sam, ids.ut3, [{ studentId: kids.Aarav, value: 10, flag: "AB" }], TODAY))).rejects.toThrow(/not both/);
    await expect(save({ Diya: 10 })).rejects.toThrow(/isn't in this class/);
    expect(await save({ Aarav: 18, Kabir: "AB" })).toEqual({ saved: 2 });
    expect(await save({ Aarav: 18, Kabir: "AB" })).toEqual({ saved: 0 }); // autosave of the same values
    await expect(run((tx) => submitSheet(tx, sam, ids.ut3, TODAY))).rejects.toThrow(/1 student has no marks yet: Riya Test/);
    // the Maths teacher can't touch English marks
    await expect(run(async (tx) => saveMarks(tx, await actor("ravi"), ids.ut3, entries({ Riya: 5 }), TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await save({ Riya: 6.5 });
    expect(await run((tx) => submitSheet(tx, sam, ids.ut3, TODAY))).toMatchObject({ status: "submitted", next: "publish" });
    await expect(save({ Riya: 7 })).rejects.toMatchObject({ code: "NOT_OPEN" });
    const sheet = await run((tx) => marksSheet(tx, sam, ids.ut3, TODAY));
    expect(sheet.counts).toEqual({ total: 3, entered: 3, absent: 1, exempt: 0 });
    expect(sheet.stats).toEqual({ average: 12.3, highest: 18, lowest: 6.5, belowPassing: 2 });
    expect(sheet.rights).toMatchObject({ edit: false, publish: true });
  });

  it("the teacher publishes (school setting); each family hears the mark", async () => {
    await run(async (tx) => publishTest(tx, await actor("sam"), ids.ut3, TODAY));
    await settle();
    const got = await inbox("results.test");
    expect(got.map((n) => n.body).sort()).toEqual([
      "Aarav got 18/20. Tap to see the class average.",
      "Aarav got 18/20. Tap to see the class average.",
      "Kabir was absent. Tap to see the class average.",
      "Riya got 6.5/20. Tap to see the class average.",
    ]);
    expect(got.every((n) => n.title === "English · Unit Test 3")).toBe(true);
    const res = await run((tx) => studentResults(tx, S, kids.Aarav, sessionId, TODAY));
    expect(res!.tests).toMatchObject([{ title: "Unit Test 3", value: 18, max: 20, percent: 90, classAverage: 12.3 }]);
  });

  it("with the check step on, the class teacher checks before results go out; a sheet can be sent back", async () => {
    await run(async (tx) => {
      await setSetting(tx, S, "marks.verifyStep", true);
      await setSetting(tx, S, "marks.testResultsPublishedBy", "admin");
    });
    const ravi = await actor("ravi");
    const neha = await actor("neha");
    const { id } = await run((tx) => createTest(tx, ravi, { sectionId: sec["7-B"], subjectId: sub.Science, title: "Unit Test 3", date: "2026-12-07", maxMarks: 25 }, TODAY));
    await run((tx) => saveMarks(tx, ravi, id, entries({ Aarav: 20, Kabir: 15, Riya: "EX" }), TODAY));
    await run((tx) => submitSheet(tx, ravi, id, TODAY));
    await expect(run((tx) => publishTest(tx, ravi, id, TODAY))).rejects.toMatchObject({ code: "NOT_READY" });
    await expect(run((tx) => verifySheet(tx, ravi, id, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" }); // not 7-B's class teacher
    await run((tx) => sendBack(tx, neha, id, "Kabir's marks look swapped with Aarav's", TODAY));
    const [back] = await inbox("marks.sent_back");
    expect(back).toMatchObject({ userId: ravi.userId, audience: "teacher", body: "Kabir's marks look swapped with Aarav's" });
    expect((await run((tx) => marksSheet(tx, ravi, id, TODAY))).returned).toBe("Kabir's marks look swapped with Aarav's");
    await run((tx) => saveMarks(tx, ravi, id, entries({ Aarav: 15, Kabir: 20 }), TODAY));
    await run((tx) => submitSheet(tx, ravi, id, TODAY));
    const toCheck = await run(async (tx) => teacherSheets(tx, S, sessionId, neha.perms, TODAY));
    expect(toCheck.toCheck.map((r) => r.id)).toEqual([id]);
    await run((tx) => verifySheet(tx, neha, id, TODAY));
    // the school said the office publishes tests, so the teacher can't
    await expect(run((tx) => publishTest(tx, ravi, id, TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await run(async (tx) => publishTest(tx, await actor("principal"), id, TODAY));
    await run(async (tx) => {
      await setSetting(tx, S, "marks.verifyStep", false);
      await setSetting(tx, S, "marks.testResultsPublishedBy", "teacher");
    });
    await settle();
  });
});

describe("half-yearly exam, end to end (acceptance)", () => {
  const paper = (subject: string, date: string, extra: Record<string, unknown> = {}) => ({ subjectId: sub[subject], date, startTime: "09:00", endTime: "12:00", maxMarks: 80, passingMarks: 27, ...extra });

  it("creates the exam and its date sheet, with clear checks", async () => {
    await expect(run((tx) => saveExam(tx, principal, { sessionId, name: "Half-yearly", classIds: [], weight: 80 }))).rejects.toThrow(/Pick the classes/);
    ids.hy = (await run((tx) => saveExam(tx, principal, { sessionId, name: "Half-yearly", classIds: [class7], weight: 80 }))).id;
    await expect(run((tx) => saveExam(tx, principal, { sessionId, name: "half-YEARLY", classIds: [class7], weight: 10 }))).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(run((tx) => saveDateSheet(tx, principal, ids.hy, class7, [paper("Mathematics", "2026-12-01", { passingMarks: 90 })]))).rejects.toThrow(/passing marks can't be more/);
    await expect(
      run((tx) => saveDateSheet(tx, principal, ids.hy, class7, [paper("Mathematics", "2026-12-01"), paper("English", "2026-12-01", { startTime: "11:00", endTime: "13:00" })])),
    ).rejects.toThrow(/Mathematics and English are both on 1 December at 9:00 AM/);
    await expect(run((tx) => publishDateSheet(tx, principal, ids.hy))).rejects.toThrow(/Add papers for Class 7/);
    const res = await run((tx) => saveDateSheet(tx, principal, ids.hy, class7, [paper("Mathematics", "2026-12-01"), paper("English", "2026-12-02"), paper("Science", "2026-12-15")]));
    expect(res).toEqual({ papers: 3, removed: 0 });
  });

  it("publishing the date sheet puts every paper on the calendar and tells parents", async () => {
    expect(await run((tx) => publishDateSheet(tx, principal, ids.hy))).toEqual({ papers: 3, sections: 2 });
    await expect(run((tx) => publishDateSheet(tx, principal, ids.hy))).rejects.toMatchObject({ code: "ALREADY_PUBLISHED" });
    await settle();
    const papers = (await calendar()).filter((c) => c.type === "exam");
    expect(papers.map((c) => [c.title, c.startDate, c.startTime, c.sectionIds?.length]).sort()).toEqual([
      ["Half-yearly: English", "2026-12-02", "09:00", 2],
      ["Half-yearly: Mathematics", "2026-12-01", "09:00", 2],
      ["Half-yearly: Science", "2026-12-15", "09:00", 2],
    ]);
    const told = await inbox("exams.datesheet");
    expect(told).toHaveLength(5); // Aarav's two parents, Kabir, Riya and Diya
    expect(told.find((n) => n.title === "Half-yearly date sheet for Diya")!.body).toBe("3 papers, 1 Dec to 15 Dec. Tap to see the dates and syllabus.");
    const res = await run((tx) => studentResults(tx, S, kids.Aarav, sessionId, TODAY));
    expect(res!.dateSheets.map((d) => [d.name, d.papers.length])).toEqual([["Half-yearly", 3]]);
    expect(res!.upcoming.map((u) => u.title)).toEqual(["Half-yearly · Science"]);
  });

  it("marks open only after each paper; a date-sheet change moves the paper quietly", async () => {
    const ravi = await actor("ravi");
    const sci = await sheetFor(ids.hy, "7-B", "Science");
    await expect(run((tx) => saveMarks(tx, ravi, sci.id, entries({ Aarav: 50 }), TODAY))).rejects.toThrow(/from 15 December/);
    await run((tx) => saveDateSheet(tx, principal, ids.hy, class7, [paper("Mathematics", "2026-12-01"), paper("English", "2026-12-02"), paper("Science", "2026-12-03")]));
    await settle();
    expect((await sheetFor(ids.hy, "7-B", "Science")).date).toBe("2026-12-03");
    expect((await calendar()).find((c) => c.title === "Half-yearly: Science")!.startDate).toBe("2026-12-03");
    expect(await inbox("exams.datesheet")).toHaveLength(5); // no second round of messages
  });

  it("teachers enter and submit; a class goes out only when all its papers are in", async () => {
    const fill = async (who: "neha" | "sam" | "ravi", subject: string, section: string, list: Record<string, number | "AB" | "EX">) => {
      const a = await actor(who);
      const s = await sheetFor(ids.hy, section, subject);
      await run((tx) => saveMarks(tx, a, s.id, entries(list), TODAY));
      return { a, s };
    };
    await fill("neha", "Mathematics", "7-B", { Aarav: 70, Kabir: 25, Riya: 60 });
    await fill("sam", "English", "7-B", { Aarav: 64, Kabir: 40, Riya: 72 });
    await fill("ravi", "Science", "7-B", { Aarav: 75, Kabir: "AB", Riya: 66 });
    await expect(run(async (tx) => publishExamResults(tx, await actor("principal"), ids.hy))).rejects.toMatchObject({ code: "NOT_READY" });
    for (const [who, subject] of [
      ["neha", "Mathematics"],
      ["sam", "English"],
    ] as const) {
      const s = await sheetFor(ids.hy, "7-B", subject);
      await run(async (tx) => submitSheet(tx, await actor(who), s.id, TODAY));
    }
    let ready = await run((tx) => publishReadiness(tx, S, ids.hy));
    expect(ready.sections.map((s) => [s.label, s.ready, s.waiting])).toEqual([
      ["7-A", false, ["Mathematics (not submitted)", "English (not submitted)", "Science (not submitted)"]],
      ["7-B", false, ["Science (not submitted)"]],
    ]);
    const sci = await sheetFor(ids.hy, "7-B", "Science");
    await run(async (tx) => submitSheet(tx, await actor("ravi"), sci.id, TODAY));
    ready = await run((tx) => publishReadiness(tx, S, ids.hy));
    expect(ready.sections.find((s) => s.label === "7-B")!.ready).toBe(true);
    const progress = await run((tx) => examProgress(tx, S, ids.hy, TODAY));
    expect(progress.totals).toMatchObject({ sheets: 6, submitted: 3, open: 3 });
    expect(progress.classes[0].sections[1].cells[sub.Mathematics]).toMatchObject({ status: "submitted", entered: 3, teacher: "Neha Sharma" });
  });

  it("the office publishes 7-B; its parents are told and can download the report card", async () => {
    // only someone with marks.publish
    await expect(run(async (tx) => publishExamResults(tx, await actor("neha"), ids.hy))).rejects.toMatchObject({ code: "FORBIDDEN" });
    const out = await run(async (tx) => publishExamResults(tx, await actor("principal"), ids.hy));
    expect(out).toEqual({ sections: ["7-B"], papers: 3, remaining: ["7-A"] });
    await settle();
    const told = await inbox("results.exam");
    expect(told.map((n) => n.title).sort()).toEqual([
      "Half-yearly results for Aarav are out",
      "Half-yearly results for Aarav are out",
      "Half-yearly results for Kabir are out",
      "Half-yearly results for Riya are out",
    ]);

    const card = await run((tx) => reportCardData(tx, S, kids.Aarav, ids.hy));
    expect(card.template).toBe("cbse");
    expect(card.rows.map((r) => [r.subject, r.cells[0]?.value, r.final, r.grade])).toEqual([
      ["Mathematics", 70, 87.5, "A2"],
      ["English", 64, 80, "B1"],
      ["Science", 75, 93.8, "A1"],
    ]);
    expect(card.totals).toEqual([{ got: 209, max: 240, pct: 87.1, grade: "A2" }]);
    expect(card.result).toEqual({ passed: true, weak: [] });
    expect(card.student).toMatchObject({ classLabel: "7-B", father: "Aarav's father", mother: "Aarav's mother" });
    expect(card.classTeacher).toBe("Neha Sharma");
    // Kabir was absent for Science: it counts as 0 and he is below the pass mark there
    const kabir = await run((tx) => reportCardData(tx, S, kids.Kabir, ids.hy));
    expect(kabir.result).toEqual({ passed: false, weak: ["Mathematics", "Science"] });
    expect(kabir.rows.find((r) => r.subject === "Science")!.cells[0]).toMatchObject({ flag: "AB", pct: 0, passed: false });

    const pdf = await run((tx) => reportCardPdf(tx, S, kids.Aarav, ids.hy));
    expect(Buffer.from(pdf.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.filename).toBe("Aarav-Test-Half-yearly-report-card.pdf");
    // 7-A isn't out yet
    await expect(run((tx) => reportCardData(tx, S, kids.Diya, ids.hy))).rejects.toMatchObject({ code: "NOT_PUBLISHED" });
  });

  it("after publishing, a change needs the permission and a reason, is audited and tells that family", async () => {
    const maths = await sheetFor(ids.hy, "7-B", "Mathematics");
    await expect(run(async (tx) => saveMarks(tx, await actor("neha"), maths.id, entries({ Aarav: 72 }), TODAY))).rejects.toMatchObject({ code: "FORBIDDEN" });
    const p = await actor("principal");
    await expect(run((tx) => saveMarks(tx, p, maths.id, entries({ Aarav: 72 }), TODAY, { reason: "x" }))).rejects.toThrow(/Say why/);
    await run((tx) => saveMarks(tx, p, maths.id, entries({ Aarav: 72 }), TODAY, { reason: "Re-totalled page 3" }));
    const [a] = await audits("marks.changed_after_publish");
    expect(a).toMatchObject({ summary: "Half-yearly · Mathematics · Class 7-B: Aarav Test 70 → 72", reason: "Re-totalled page 3", actorName: "Pia Principal" });
    await settle();
    const told = await inbox("marks.corrected");
    expect(told.map((n) => n.title)).toEqual(["Marks corrected for Aarav", "Marks corrected for Aarav"]);
  });

  it("analysis by section and subject; the exam is complete when every class is out", async () => {
    const an = await run((tx) => examAnalysis(tx, S, ids.hy));
    const b = an.sections.find((s) => s.label === "7-B")!;
    expect(b).toMatchObject({ students: 3, appeared: 3, published: true, passPercent: 66.7 });
    expect(b.top.map((t) => t.name)).toEqual(["Aarav Test", "Riya Test", "Kabir Test"]);
    expect(an.subjects.find((s) => s.name === "Mathematics")).toMatchObject({ highest: 90, lowest: 31.3, passPercent: 66.7 });
    // 7-A's teachers finish and the office publishes the rest
    for (const [who, subject, v] of [
      ["neha", "Mathematics", 55],
      ["sam", "English", 61],
      ["ravi", "Science", 58],
    ] as const) {
      const s = await sheetFor(ids.hy, "7-A", subject);
      const a = await actor(who);
      await run((tx) => saveMarks(tx, a, s.id, entries({ Diya: v }), TODAY));
      await run((tx) => submitSheet(tx, a, s.id, TODAY));
    }
    expect(await run(async (tx) => publishExamResults(tx, await actor("principal"), ids.hy))).toMatchObject({ sections: ["7-A"], remaining: [] });
    const [e] = await run((tx) => tx.execute<{ status: string }>(sql`select status from exams where id = ${ids.hy}`));
    expect(e.status).toBe("results_out");
    await expect(run((tx) => deleteExam(tx, principal, ids.hy))).rejects.toMatchObject({ code: "IN_USE" });
  });

  it("an earlier exam with a lower weight makes the report card cumulative", async () => {
    const pt = (await run((tx) => saveExam(tx, principal, { sessionId, name: "Periodic Test 1", classIds: [class7], weight: 20 }))).id;
    await run((tx) =>
      saveDateSheet(tx, principal, pt, class7, [
        { subjectId: sub.Mathematics, date: "2026-09-10", maxMarks: 40 },
        { subjectId: sub.English, date: "2026-09-11", maxMarks: 40 },
        { subjectId: sub.Science, date: "2026-09-12", maxMarks: 40 },
      ]),
    );
    await run((tx) => publishDateSheet(tx, principal, pt));
    for (const [who, subject, v] of [
      ["neha", "Mathematics", 20],
      ["sam", "English", 40],
      ["ravi", "Science", 30],
    ] as const) {
      const s = await sheetFor(pt, "7-B", subject);
      const a = await actor(who);
      await run((tx) => saveMarks(tx, a, s.id, entries({ Aarav: v, Kabir: v, Riya: v }), TODAY));
      await run((tx) => submitSheet(tx, a, s.id, TODAY));
    }
    await run(async (tx) => publishExamResults(tx, await actor("principal"), pt, [sec["7-B"]]));
    const card = await run((tx) => reportCardData(tx, S, kids.Aarav, ids.hy));
    expect(card.cumulative).toBe(true);
    expect(card.exams.map((e) => [e.name, e.weight])).toEqual([
      ["Periodic Test 1", 20],
      ["Half-yearly", 80],
    ]);
    // Maths: 50% × 20 + 90% × 80 → 82%
    expect(card.rows.find((r) => r.subject === "Mathematics")).toMatchObject({ final: 82, grade: "A2" });
    // as of the periodic test, only that exam is on it
    const early = await run((tx) => reportCardData(tx, S, kids.Aarav, pt));
    expect(early.exams.map((e) => e.name)).toEqual(["Periodic Test 1"]);
    const pdf = await run((tx) => reportCardPdf(tx, S, kids.Aarav, ids.hy));
    expect(pdf.bytes.length).toBeGreaterThan(1500);
  });
});

describe("tenancy", () => {
  it("marks stay inside the school", async () => {
    const other = await withTenant({ schoolId: "beef0e0e-0000-4000-8000-0000000000ff" }, (tx) => tx.select().from(assessments).where(eq(assessments.schoolId, S)));
    expect(other).toHaveLength(0);
  });
});

describe("REST for the apps", () => {
  type Handler = (req: NextRequest, route: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const send = (handler: Handler, url: string, params: Record<string, string>, init: { token?: string; method?: string; body?: unknown; key?: string } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    if (init.key) headers["idempotency-key"] = init.key;
    return handler(new NextRequest(`http://localhost${url}`, { method: init.method ?? "GET", headers, body: init.body ? JSON.stringify(init.body) : undefined }), { params: Promise.resolve(params) });
  };
  const call = async (...args: Parameters<typeof send>) => {
    const res = await send(...args);
    const json = await res.json();
    observe(args[3]?.method ?? "GET", args[1], res.status, json, res.headers.get("content-type"));
    return { status: res.status, json };
  };
  const teacher = (who: "neha" | "sam") => signAccessToken({ sub: people[who], srf: "teacher", cid: "test-app", did: "test-device", sch: S });
  const admin = (userId: string) => signAccessToken({ sub: userId, srf: "admin", cid: "vps-admin", did: "test-device", sch: S });
  const parent = async (mobile: string, children: string[]) => {
    const [u] = await withSystem((tx) => tx.select().from(users).where(eq(users.mobile, mobile)));
    return signAccessToken({ sub: u.id, srf: "family", cid: "test-app", did: "test-device", stu: children });
  };

  it("the teacher app lists, fills and submits a marks sheet; retries are safe", async () => {
    const neha = await actor("neha");
    const { id } = await run((tx) => createTest(tx, neha, { sectionId: sec["7-B"], subjectId: sub.Mathematics, title: "Unit Test 9", date: TODAY, maxMarks: 20 }, TODAY));
    const token = await teacher("neha");
    expect((await call(listGET, "/api/teacher/v1/assessments", {})).status).toBe(401);
    const list = await call(listGET, "/api/teacher/v1/assessments", {}, { token });
    expect(list.status).toBe(200);
    expect(list.json.toEnter.find((r: { id: string }) => r.id === id)).toMatchObject({ title: "Unit Test 9", section: { label: "7-B" }, subject: { name: "Mathematics" }, entered: 0, strength: 3 });

    const sheet = await call(sheetGET, `/api/teacher/v1/assessments/${id}`, { id }, { token });
    expect(sheet.json).toMatchObject({ status: "open", maxMarks: 20, can: { edit: true, submit: true } });
    expect(sheet.json.students.map((s: { name: string }) => s.name).sort()).toEqual(["Aarav Test", "Kabir Test", "Riya Test"]);
    // Sam doesn't teach Maths
    expect((await call(sheetGET, `/api/teacher/v1/assessments/${id}`, { id }, { token: await teacher("sam") })).status).toBe(403);

    const tooHigh = await call(marksPUT, `/api/teacher/v1/assessments/${id}/marks`, { id }, { token, method: "PUT", body: { entries: [{ studentId: kids.Aarav, value: 21, flag: null }] } });
    expect(tooHigh.status).toBe(422);
    const body = { entries: [{ studentId: kids.Aarav, value: 18.5, flag: null }, { studentId: kids.Kabir, value: null, flag: "AB" }] };
    const first = await call(marksPUT, `/api/teacher/v1/assessments/${id}/marks`, { id }, { token, method: "PUT", body, key: "marks-ut9-0001" });
    expect(first).toEqual({ status: 200, json: { saved: 2 } });
    const again = await call(marksPUT, `/api/teacher/v1/assessments/${id}/marks`, { id }, { token, method: "PUT", body, key: "marks-ut9-0001" });
    expect(again.json).toEqual({ saved: 2 });

    const early = await call(submitPOST, `/api/teacher/v1/assessments/${id}/submit`, { id }, { token, method: "POST", body: {} });
    expect(early.status).toBe(422);
    expect(early.json.error.message).toMatch(/1 student has no marks yet: Riya Test/);
    const done = await call(submitPOST, `/api/teacher/v1/assessments/${id}/submit`, { id }, { token, method: "POST", body: { entries: [{ studentId: kids.Riya, value: 15, flag: null }] }, key: "submit-ut9-0001" });
    expect(done.status).toBe(200);
    expect(done.json.status).toBe("submitted");
    const [a] = await run((tx) => tx.select().from(assessments).where(eq(assessments.id, id)));
    expect(a.status).toBe("submitted");
  });

  it("POST /api/admin/v1/exams/{id}/results/publish publishes ready classes, for the office only", async () => {
    const pt2 = (await run((tx) => saveExam(tx, principal, { sessionId, name: "Periodic Test 2", classIds: [class7], weight: 0 }))).id;
    await run((tx) => saveDateSheet(tx, principal, pt2, class7, [{ subjectId: sub.Mathematics, date: "2026-12-04", maxMarks: 40 }]));
    await run((tx) => publishDateSheet(tx, principal, pt2));
    const s = await sheetFor(pt2, "7-B", "Mathematics");
    const neha = await actor("neha");
    await run((tx) => saveMarks(tx, neha, s.id, entries({ Aarav: 30, Kabir: 22, Riya: 35 }), TODAY));
    await run((tx) => submitSheet(tx, neha, s.id, TODAY));

    const url = `/api/admin/v1/exams/${pt2}/results/publish`;
    // a teacher-app token is the wrong audience; a teacher's admin token has no admin panel
    expect((await call(publishPOST, url, { id: pt2 }, { token: await teacher("neha"), method: "POST", body: {} })).status).toBe(401);
    expect((await call(publishPOST, url, { id: pt2 }, { token: await admin(people.neha), method: "POST", body: {} })).status).toBe(403);
    const token = await admin(principal.userId);
    const res = await call(publishPOST, url, { id: pt2 }, { token, method: "POST", body: {}, key: "publish-pt2-0001" });
    expect(res).toEqual({ status: 200, json: { sections: ["7-B"], papers: 1, remaining: ["7-A"] } });
    // the same key gets the same answer, without publishing twice
    expect((await call(publishPOST, url, { id: pt2 }, { token, method: "POST", body: {}, key: "publish-pt2-0001" })).json).toEqual(res.json);
    const nothing = await call(publishPOST, url, { id: pt2 }, { token, method: "POST", body: {} });
    expect(nothing).toMatchObject({ status: 409, json: { error: { code: "NOT_READY" } } });
    expect((await audits("exams.results_published")).filter((a) => a.summary?.includes("Periodic Test 2"))).toHaveLength(1);
  });

  it("the parent app reads results and downloads the report card, only for its own child", async () => {
    const token = await parent(m(10), [kids.Aarav]);
    const res = await call(resultsGET, `/api/family/v1/students/${kids.Aarav}/results`, { id: kids.Aarav }, { token });
    expect(res.status).toBe(200);
    expect(res.json.section.label).toBe("7-B");
    expect(res.json.exams.map((e: { name: string }) => e.name)).toEqual(["Periodic Test 2", "Half-yearly", "Periodic Test 1"]);
    const hy = res.json.exams.find((e: { name: string }) => e.name === "Half-yearly");
    expect(hy).toMatchObject({ got: 211, max: 240, grade: "A2", reportCardUrl: `/api/family/v1/students/${kids.Aarav}/reportcards/${ids.hy}` });
    expect(hy.papers.find((p: { subject: { name: string } }) => p.subject.name === "Mathematics")).toMatchObject({ value: 72, maxMarks: 80, grade: "A2" });
    // Unit Test 9 is submitted, not published: parents don't see it yet
    expect(res.json.tests.map((t: { title: string }) => t.title)).not.toContain("Unit Test 9");

    const pdf = await send(cardGET, `/api/family/v1/students/${kids.Aarav}/reportcards/${ids.hy}`, { id: kids.Aarav, examId: ids.hy }, { token });
    observe("GET", `/api/family/v1/students/${kids.Aarav}/reportcards/${ids.hy}`, pdf.status, null, pdf.headers.get("content-type"));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("x-api-version")).toBe("v1");
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    // Diya isn't this parent's child
    expect((await call(resultsGET, `/api/family/v1/students/${kids.Diya}/results`, { id: kids.Diya }, { token })).status).toBe(403);
    expect((await call(cardGET, `/api/family/v1/students/${kids.Diya}/reportcards/${ids.hy}`, { id: kids.Diya, examId: ids.hy }, { token })).status).toBe(403);
  });
});
