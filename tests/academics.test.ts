/**
 * Academic spine: sessions → classes → sections/subjects → assignments →
 * enrollment, and a full year-end rollover from 2026-27 into 2027-28.
 * Acceptance from the plan: run 2026-27, roll over, still read 2026-27.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { sqlClient } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import type { Tx } from "@/server/db/client";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { staff, students } from "@/server/core/people/schema";
import { auditLogs } from "@/server/core/audit/schema";
import { outboxEvents } from "@/server/core/events/schema";
import { enrollments, sections, teacherAssignments } from "@/server/core/academics/schema";
import type { AcademicActor } from "@/server/core/academics/common";
import { createSession, makeCurrent, listSessions, updateSession } from "@/server/core/academics/sessions";
import { addStandardClasses, copySubjects, createSections, createSubjects, deleteSection, listClasses, listSubjects, moveClass, structureOverview } from "@/server/core/academics/structure";
import { assignmentBoard, setTeacher } from "@/server/core/academics/assignments";
import { assignRollNumbers, enrollStudent, sectionRoster, withdrawStudent } from "@/server/core/academics/enrollment";
import { applyPromotions, copyStructure, createNextSession, promotionSheet, rolloverState } from "@/server/core/academics/rollover";

const S = "acadacad-0000-4000-8000-0000000000a1";
const OTHER = "acadacad-0000-4000-8000-0000000000b2";
const MOBILES = ["9876522001", "9876522002", "9876522003"];
let actor: AcademicActor;
let t1: string;
let t2: string;
const kids: Record<string, string> = {};

const run = <T,>(fn: (tx: Tx) => Promise<T>) => withTenant({ schoolId: S, userId: actor.userId }, fn);

beforeAll(async () => {
  await withSystem(async (tx) => {
    await tx.delete(schools).where(inArray(schools.id, [S, OTHER]));
    await tx.delete(users).where(inArray(users.mobile, MOBILES));
    await tx.insert(schools).values([
      { id: S, code: "ACAD-T", name: "Spine Test School" },
      { id: OTHER, code: "ACAD-O", name: "Other School" },
    ]);
  });
  const [p, a, b] = await withSystem((tx) =>
    tx
      .insert(users)
      .values([
        { mobile: MOBILES[0], name: "Pia Principal" },
        { mobile: MOBILES[1], name: "Neha Class Teacher" },
        { mobile: MOBILES[2], name: "Ravi Maths" },
      ])
      .returning(),
  );
  actor = { schoolId: S, userId: p.id, name: p.name };
  await withTenant({ schoolId: S }, async (tx) => {
    const [x, y] = await tx
      .insert(staff)
      .values([
        { schoolId: S, userId: a.id, employeeNo: "T1" },
        { schoolId: S, userId: b.id, employeeNo: "T2" },
      ])
      .returning();
    t1 = x.id;
    t2 = y.id;
    const rows = await tx
      .insert(students)
      .values(["Aarav", "Bela", "Chirag", "Diya", "Esha"].map((n, i) => ({ schoolId: S, admissionNo: `A${i + 1}`, firstName: n, lastName: "Test" })))
      .returning();
    for (const r of rows) kids[r.firstName] = r.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.delete(auditLogs).where(inArray(auditLogs.schoolId, [S, OTHER]));
    await tx.delete(outboxEvents).where(inArray(outboxEvents.schoolId, [S, OTHER]));
    await tx.delete(schools).where(inArray(schools.id, [S, OTHER]));
    await tx.delete(users).where(inArray(users.mobile, MOBILES));
  });
  await sqlClient.end();
});

let y1: string;
const sec: Record<string, string> = {};

describe("sessions", () => {
  it("the first session becomes current; later ones are upcoming; dates cannot overlap", async () => {
    const first = await run((tx) => createSession(tx, actor, { name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31" }));
    y1 = first.id;
    expect(first.status).toBe("current");
    await expect(run((tx) => createSession(tx, actor, { name: "Overlap", startDate: "2027-01-01", endDate: "2027-12-31" }))).rejects.toMatchObject({ code: "SESSION_OVERLAP" });
    await expect(run((tx) => createSession(tx, actor, { name: "2026-27", startDate: "2030-04-01", endDate: "2031-03-31" }))).rejects.toMatchObject({ code: "SESSION_NAME_TAKEN" });
    await expect(run((tx) => updateSession(tx, actor, y1, { name: "2026-27", startDate: "2026-04-01", endDate: "2026-03-01" }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });
});

describe("classes, sections & subjects", () => {
  it("adds standard classes once, in order, and can reorder them", async () => {
    expect(await run((tx) => addStandardClasses(tx, actor, ["Class 7", "Class 6"]))).toBe(2);
    expect(await run((tx) => addStandardClasses(tx, actor, ["Class 6"]))).toBe(0);
    let list = await run((tx) => listClasses(tx, S));
    expect(list.map((c) => c.name)).toEqual(["Class 6", "Class 7"]);
    await run((tx) => moveClass(tx, actor, list[1].id, "up"));
    list = await run((tx) => listClasses(tx, S));
    expect(list[0].name).toBe("Class 7");
    await run((tx) => moveClass(tx, actor, list[0].id, "down"));
  });

  it("creates sections per session and copies subjects between classes", async () => {
    const [c6, c7] = await run((tx) => listClasses(tx, S));
    const six = await run((tx) => createSections(tx, actor, y1, c6.id, ["a", "B"], { capacity: 40 }));
    const seven = await run((tx) => createSections(tx, actor, y1, c7.id, ["A"]));
    sec["6-A"] = six.find((s) => s.name === "A")!.id;
    sec["6-B"] = six.find((s) => s.name === "B")!.id;
    sec["7-A"] = seven[0].id;
    await expect(run((tx) => createSections(tx, actor, y1, c6.id, ["A"]))).rejects.toMatchObject({ code: "DUPLICATE" });

    await run((tx) =>
      createSubjects(tx, actor, y1, c6.id, [
        { name: "Mathematics", code: "MAT", color: "#7c3aed" },
        { name: "English", code: "ENG", color: "#2563eb" },
      ]),
    );
    expect(await run((tx) => copySubjects(tx, actor, y1, c6.id, [c7.id]))).toBe(2);
    expect(await run((tx) => copySubjects(tx, actor, y1, c6.id, [c7.id]))).toBe(0);
    const subs = await run((tx) => listSubjects(tx, S, y1));
    expect(subs.filter((s) => s.classId === c7.id).map((s) => s.name)).toEqual(["Mathematics", "English"]);
  });
});

describe("teacher assignments", () => {
  it("one class teacher per section, one teacher per subject per section; the board shows gaps", async () => {
    const subs = await run((tx) => listSubjects(tx, S, y1));
    const [c6] = await run((tx) => listClasses(tx, S));
    const maths6 = subs.find((s) => s.classId === c6.id && s.name === "Mathematics")!;
    await run((tx) => setTeacher(tx, actor, { sectionId: sec["6-A"], subjectId: null, staffId: t2 }));
    await run((tx) => setTeacher(tx, actor, { sectionId: sec["6-A"], subjectId: null, staffId: t1 })); // replaces
    await run((tx) => setTeacher(tx, actor, { sectionId: sec["7-A"], subjectId: null, staffId: t2 }));
    await run((tx) => setTeacher(tx, actor, { sectionId: sec["6-A"], subjectId: maths6.id, staffId: t2 }));
    const englishOf7 = subs.find((s) => s.classId !== c6.id && s.name === "English")!;
    await expect(run((tx) => setTeacher(tx, actor, { sectionId: sec["6-A"], subjectId: englishOf7.id, staffId: t2 }))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const b = await run((tx) => assignmentBoard(tx, S, y1));
    const sixA = b.board[0].sections.find((s) => s.name === "A")!;
    expect(sixA.classTeacher?.staffId).toBe(t1);
    expect(sixA.subjects[maths6.id]?.staffId).toBe(t2);
    expect(b.stats.sectionsWithoutClassTeacher).toBe(1); // 6-B
    expect(b.teachers.find((t) => t.staffId === t2)?.classTeacherOf).toEqual(["7-A"]);
  });
});

describe("enrollment", () => {
  it("one active enrollment per session; a mid-year move keeps the history", async () => {
    for (const n of ["Aarav", "Bela", "Chirag"]) await run((tx) => enrollStudent(tx, actor, { studentId: kids[n], sectionId: sec["6-A"], fromDate: "2026-04-01" }));
    await run((tx) => enrollStudent(tx, actor, { studentId: kids.Diya, sectionId: sec["7-A"], fromDate: "2026-04-01" }));
    await run((tx) => enrollStudent(tx, actor, { studentId: kids.Esha, sectionId: sec["6-A"], fromDate: "2026-04-01" }));

    await run((tx) => enrollStudent(tx, actor, { studentId: kids.Chirag, sectionId: sec["6-B"], fromDate: "2026-09-01" }));
    const history = await run((tx) => tx.select().from(enrollments).where(eq(enrollments.studentId, kids.Chirag)).orderBy(enrollments.fromDate));
    expect(history.map((h) => [h.status, h.toDate])).toEqual([
      ["transferred", "2026-08-31"],
      ["active", null],
    ]);
    const roster = await run((tx) => sectionRoster(tx, S, sec["6-A"]));
    expect(roster.map((r) => r.firstName)).toEqual(["Aarav", "Bela", "Esha"]);
    await expect(run((tx) => deleteSection(tx, actor, sec["6-B"]))).rejects.toMatchObject({ code: "SECTION_HAS_STUDENTS" });
  });

  it("a student who leaves mid-year keeps the record but is no longer on the roster", async () => {
    await run((tx) => withdrawStudent(tx, actor, { studentId: kids.Esha, date: "2026-11-15", reason: "Family moved to Pune" }));
    const roster = await run((tx) => sectionRoster(tx, S, sec["6-A"]));
    expect(roster.map((r) => r.firstName)).toEqual(["Aarav", "Bela"]);
    const [e] = await run((tx) => tx.select().from(enrollments).where(eq(enrollments.studentId, kids.Esha)));
    expect([e.status, e.toDate]).toEqual(["left", "2026-11-15"]);
  });

  it("other schools cannot see these sections", async () => {
    const rows = await withTenant({ schoolId: OTHER }, (tx) => tx.select().from(sections).where(eq(sections.sessionId, y1)));
    expect(rows).toHaveLength(0);
  });
});

describe("year-end rollover", () => {
  let y2: string;

  it("creates 2027-28 with suggested dates and copies the structure (assignments as drafts)", async () => {
    const next = await run((tx) => createNextSession(tx, actor));
    y2 = next.id;
    expect([next.name, next.startDate, next.endDate, next.status]).toEqual(["2027-28", "2027-04-01", "2028-03-31", "upcoming"]);
    const res = await run((tx) => copyStructure(tx, actor, { sections: true, subjects: true, assignments: true }));
    expect(res).toMatchObject({ sections: 3, subjects: 4, assignments: 3 });
    const again = await run((tx) => copyStructure(tx, actor, { sections: true, subjects: true, assignments: true }));
    expect(again).toMatchObject({ sections: 0, subjects: 0, assignments: 0 });
  });

  it("promotes, detains and graduates; the current year stays intact until Make current", async () => {
    const sheet = await run((tx) => promotionSheet(tx, S, sec["6-A"]));
    expect(sheet.finalClass).toBe(false);
    expect(sheet.targets.find((t) => t.id === sheet.defaults.promoted)?.label).toBe("7-A");
    await run((tx) =>
      applyPromotions(tx, actor, sec["6-A"], [
        { studentId: kids.Aarav, decision: "promoted" },
        { studentId: kids.Bela, decision: "detained" },
      ]),
    );
    const seven = await run((tx) => promotionSheet(tx, S, sec["7-A"]));
    expect(seven.finalClass).toBe(true);
    await run((tx) => applyPromotions(tx, actor, sec["7-A"], [{ studentId: kids.Diya, decision: "promoted" }]));
    await run((tx) => applyPromotions(tx, actor, sec["6-B"], [{ studentId: kids.Chirag, decision: "left" }]));

    // Still on this year's rosters.
    expect((await run((tx) => sectionRoster(tx, S, sec["6-A"]))).length).toBe(2);
    const state = await run((tx) => rolloverState(tx, S));
    expect(state.totals).toMatchObject({ students: 4, decided: 4, promoted: 1, detained: 1, left: 1, completed: 1 });
    expect(state.copied?.enrolled).toBe(2);

    // Changing a decision replaces next year's placement.
    await run((tx) => applyPromotions(tx, actor, sec["6-A"], [{ studentId: kids.Bela, decision: "promoted" }]));
    await run((tx) => applyPromotions(tx, actor, sec["6-A"], [{ studentId: kids.Bela, decision: "detained" }]));
    const bela = await run((tx) => tx.select().from(enrollments).where(and(eq(enrollments.studentId, kids.Bela), eq(enrollments.sessionId, y2))));
    expect(bela).toHaveLength(1);
  });

  it("assigns roll numbers and Make current applies every decision", async () => {
    await run((tx) => assignRollNumbers(tx, actor, y2, "alphabetical"));
    const res = await run((tx) => makeCurrent(tx, actor, y2));
    expect(res).toEqual({ closed: "2026-27", applied: 4 });

    const sessions = await run((tx) => listSessions(tx, S));
    expect(Object.fromEntries(sessions.map((s) => [s.name, s.status]))).toEqual({ "2027-28": "current", "2026-27": "closed" });

    const old = await run((tx) => tx.select({ studentId: enrollments.studentId, status: enrollments.status }).from(enrollments).where(and(eq(enrollments.sessionId, y1), inArray(enrollments.status, ["promoted", "detained", "left", "completed"]))));
    const statusOf = Object.fromEntries(old.map((o) => [o.studentId, o.status]));
    expect([statusOf[kids.Aarav], statusOf[kids.Bela], statusOf[kids.Chirag], statusOf[kids.Diya]]).toEqual(["promoted", "detained", "left", "completed"]);

    const people = await run((tx) => tx.select({ id: students.id, status: students.status }).from(students));
    const st = Object.fromEntries(people.map((p) => [p.id, p.status]));
    expect([st[kids.Aarav], st[kids.Chirag], st[kids.Diya]]).toEqual(["active", "left", "alumni"]);

    const drafts = await run((tx) => tx.select().from(teacherAssignments).where(and(eq(teacherAssignments.sessionId, y2), eq(teacherAssignments.status, "draft"))));
    expect(drafts).toHaveLength(0);
    const events = await run((tx) => tx.select().from(outboxEvents).where(eq(outboxEvents.name, "SessionMadeCurrent")));
    expect(events.length).toBe(2); // first session + the rollover
  });

  it("the closed year is read-only, but still readable — and correctable with session.edit_closed", async () => {
    const [c6] = await run((tx) => listClasses(tx, S));
    await expect(run((tx) => createSections(tx, actor, y1, c6.id, ["Z"]))).rejects.toMatchObject({ code: "SESSION_CLOSED" });
    await expect(run((tx) => setTeacher(tx, actor, { sectionId: sec["6-B"], subjectId: null, staffId: t1 }))).rejects.toMatchObject({ code: "SESSION_CLOSED" });

    const overview = await run((tx) => structureOverview(tx, S, y1));
    expect(overview.find((c) => c.name === "Class 6")?.sections.map((s) => [s.name, s.students])).toEqual([
      ["A", 2],
      ["B", 1],
    ]);
    // Last year's register still shows who finished the year in 6-A (Esha left in November).
    expect((await run((tx) => sectionRoster(tx, S, sec["6-A"]))).map((r) => r.firstName)).toEqual(["Aarav", "Bela"]);

    await run((tx) => setTeacher(tx, { ...actor, canEditClosed: true }, { sectionId: sec["6-B"], subjectId: null, staffId: t1 }));
    const [log] = await run((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "assignment.changed")).orderBy(auditLogs.createdAt).limit(1).offset(4));
    expect(log.summary).toContain("closed session correction");
  });
});
