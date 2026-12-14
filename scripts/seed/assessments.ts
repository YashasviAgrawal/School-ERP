import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { classes, enrollments, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { staff } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { loadPermissionSet } from "@/server/core/rbac/engine";
import type { AcademicActor } from "@/server/core/academics/common";
import type { MarksActor } from "@/server/modules/assessments/common";
import { createTest } from "@/server/modules/assessments/tests";
import { publishDateSheet, saveDateSheet, saveExam, type PaperInput } from "@/server/modules/assessments/exams";
import { publishExamResults, publishTest, saveMarks, submitSheet, type MarkEntry } from "@/server/modules/assessments/marks";
import { assessments } from "@/server/modules/assessments/schema";
import { addDays, todayISO, weekday } from "@/lib/dates";
import { rng } from "./data";
import type { SeededSchool } from "./core";

const SYLLABUS: Record<string, string[]> = {
  Mathematics: ["Integers and fractions", "Simple equations, lines and angles", "Ratio and percentage, data handling", "Perimeter and area"],
  English: ["Prose: lessons 1–3, grammar: tenses", "Poems 1–4, letter writing", "Unseen passage, reported speech"],
  Science: ["Nutrition in plants and animals", "Heat, acids and bases", "Weather, respiration in organisms"],
  "Social Science": ["Medieval India, our environment", "Democracy, air and water"],
  Hindi: ["पाठ 1–4, व्याकरण: संज्ञा, सर्वनाम", "पाठ 5–8, पत्र लेखन"],
  Sanskrit: ["शब्द रूप, धातु रूप, पाठ 1–3"],
  Computer: ["Word processing, internet safety"],
  EVS: ["Plants around us, our body", "Water, food we eat"],
  Art: ["Shading and colour wheel"],
};

/** The next school day on or after a date (no Sundays). */
const schoolDay = (d: string) => (weekday(d) === 0 ? addDays(d, 1) : d);

/**
 * St. Anthony's, classes 3–8: Periodic Test 1 and the Half-yearly with results out
 * (except 8-B, still waiting for Science), the Annual exam as a draft date sheet, and
 * class tests through the term: published, one to enter today, one coming up.
 */
export async function seedAssessments(tx: Tx, school: SeededSchool) {
  const today = todayISO();
  if (today < "2026-10-20" || today > "2027-03-20") {
    console.log("  assessments: skipped (today is outside the demo term)");
    return;
  }
  const rand = rng(909);
  const schoolId = school.id;
  const sessionId = school.currentSessionId;
  const principal = school.staffByEmp.get("EMP001")!;
  const [p] = await tx.select({ name: users.name }).from(users).where(eq(users.id, principal.userId));
  const office: AcademicActor = { schoolId, userId: principal.userId, name: p.name };

  // people: each subject's teacher acts for their own sheets
  const perms = new Map<string, MarksActor>();
  const actorFor = async (userId: string, name: string) => {
    if (!perms.has(userId))
      perms.set(userId, { schoolId, userId, name, perms: await loadPermissionSet(tx, schoolId, userId, sessionId), timeZone: "Asia/Kolkata", surface: "teacher" });
    return perms.get(userId)!;
  };
  const officeMarks = { ...(await actorFor(principal.userId, p.name)), surface: "admin" as const };
  const teachers = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, userId: staff.userId, name: users.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(teacherAssignments.sessionId, sessionId), eq(teacherAssignments.status, "active"), isNotNull(teacherAssignments.subjectId)));
  const teacherOf = async (sectionId: string, subjectId: string) => {
    const t = teachers.find((x) => x.sectionId === sectionId && x.subjectId === subjectId);
    return t ? actorFor(t.userId, t.name) : officeMarks;
  };

  // classes 3–8 with their sections, subjects and students
  const cls = await tx
    .select({ id: classes.id, short: classes.shortName })
    .from(classes)
    .where(and(eq(classes.schoolId, schoolId), inArray(classes.shortName, ["3", "4", "5", "6", "7", "8"])))
    .orderBy(asc(classes.displayOrder));
  const classIds = cls.map((c) => c.id);
  const secs = await tx.select({ id: sections.id, classId: sections.classId, name: sections.name }).from(sections).where(and(eq(sections.sessionId, sessionId), inArray(sections.classId, classIds)));
  const subs = await tx.select({ id: subjects.id, classId: subjects.classId, name: subjects.name }).from(subjects).where(and(eq(subjects.sessionId, sessionId), inArray(subjects.classId, classIds))).orderBy(asc(subjects.displayOrder));
  const roster = await tx.select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId }).from(enrollments).where(and(eq(enrollments.sessionId, sessionId), inArray(enrollments.sectionId, secs.map((s) => s.id))));
  const label = (sectionId: string) => {
    const s = secs.find((x) => x.id === sectionId)!;
    return `${cls.find((c) => c.id === s.classId)!.short}-${s.name}`;
  };

  // every child has a steady level; each paper wobbles around it
  const level = new Map(roster.map((r) => [r.studentId, 0.45 + rand() * 0.5]));
  const marksFor = (sectionId: string, max: number, opts: { skip?: number } = {}): MarkEntry[] =>
    roster
      .filter((r) => r.sectionId === sectionId)
      .slice(0, opts.skip != null ? -opts.skip || undefined : undefined)
      .map((r) => {
        if (rand() < 0.025) return { studentId: r.studentId, value: null, flag: "AB" as const };
        const p = Math.min(1, Math.max(0.12, level.get(r.studentId)! + (rand() - 0.5) * 0.22));
        const raw = max * p;
        return { studentId: r.studentId, value: max >= 50 ? Math.round(raw) : Math.round(raw * 2) / 2, flag: null };
      });

  /* ------------------------------------------------------------- exams */
  const paperRows = (classId: string, start: string, gap: number, max: number, pass: number, syllabusIdx: number): PaperInput[] => {
    let d = schoolDay(start);
    return subs
      .filter((s) => s.classId === classId)
      .map((s) => {
        const row: PaperInput = { subjectId: s.id, date: d, startTime: "09:00", endTime: max >= 80 ? "12:00" : "10:30", maxMarks: max, passingMarks: pass, syllabus: SYLLABUS[s.name]?.[syllabusIdx % (SYLLABUS[s.name]?.length ?? 1)] ?? null };
        d = schoolDay(addDays(d, gap));
        return row;
      });
  };

  const runExam = async (name: string, weight: number, start: string, max: number, pass: number, idx: number, opts: { hold?: { section: string; subject: string } } = {}) => {
    const { id } = await saveExam(tx, office, { sessionId, name, classIds, weight });
    for (const c of cls) await saveDateSheet(tx, office, id, c.id, paperRows(c.id, start, max >= 80 ? 2 : 1, max, pass, idx));
    await publishDateSheet(tx, office, id);
    const sheets = await tx.select().from(assessments).where(eq(assessments.examId, id));
    for (const sh of sheets) {
      const who = await teacherOf(sh.sectionId, sh.subjectId);
      const held = opts.hold && label(sh.sectionId) === opts.hold.section && subs.find((s) => s.id === sh.subjectId)?.name === opts.hold.subject;
      await saveMarks(tx, who, sh.id, marksFor(sh.sectionId, max, held ? { skip: 4 } : {}), today);
      if (!held) await submitSheet(tx, who, sh.id, today);
    }
    const ready = [...new Set(sheets.map((s) => s.sectionId))].filter((s) => !opts.hold || label(s) !== opts.hold.section);
    await publishExamResults(tx, officeMarks, id, ready);
    return { id, sheets: sheets.length };
  };

  const pt1 = await runExam("Periodic Test 1", 10, "2026-07-20", 40, 13, 0);
  const hyStart = addDays(today, -42) < "2026-09-01" ? "2026-09-21" : addDays(today, -42);
  const hy = await runExam("Half-yearly", 40, hyStart, 80, 27, 1, { hold: { section: "8-B", subject: "Science" } });

  // Annual: a draft date sheet, only Class 7 done so far
  const annualStart = schoolDay("2027-03-01");
  const { id: annual } = await saveExam(tx, office, { sessionId, name: "Annual", classIds, weight: 50 });
  const c7 = cls.find((c) => c.short === "7")!;
  await saveDateSheet(tx, office, annual, c7.id, paperRows(c7.id, annualStart, 2, 80, 27, 2));

  /* -------------------------------------------------------- class tests */
  let tests = 0;
  const test = async (sectionLabel: string, subject: string, title: string, date: string, max: number, state: "published" | "submitted" | "partial" | "none") => {
    const sec = secs.find((s) => label(s.id) === sectionLabel);
    const sub = sec && subs.find((s) => s.classId === sec.classId && s.name === subject);
    if (!sec || !sub) return;
    const who = await teacherOf(sec.id, sub.id);
    const syl = SYLLABUS[subject]?.[tests % (SYLLABUS[subject]?.length ?? 1)] ?? null;
    const { id } = await createTest(tx, who, { sectionId: sec.id, subjectId: sub.id, title, date, maxMarks: max, passingMarks: Math.round(max * 0.33), syllabus: syl }, addDays(date, 1) > today ? today : addDays(date, 1));
    tests++;
    if (state === "none") return;
    await saveMarks(tx, who, id, marksFor(sec.id, max, state === "partial" ? { skip: 5 } : {}), today);
    if (state === "partial") return;
    await submitSheet(tx, who, id, today);
    if (state === "published") await publishTest(tx, who, id, today);
  };

  const recent = [-95, -70, -24, -10];
  for (const l of ["6-A", "6-B", "7-A", "7-B", "8-A", "8-B"])
    for (const [i, off] of recent.entries()) await test(l, "Mathematics", `Unit Test ${i + 1}`, schoolDay(addDays(today, off)), 20, "published");
  for (const [i, off] of [-80, -18].entries()) {
    await test("7-B", "English", `Class Test ${i + 1}`, schoolDay(addDays(today, off)), 25, "published");
    await test("7-B", "Science", `Unit Test ${i + 1}`, schoolDay(addDays(today, off - 3)), 20, "published");
    await test("3-A", "EVS", `Class Test ${i + 1}`, schoolDay(addDays(today, off)), 20, "published");
    await test("3-A", "Mathematics", `Unit Test ${i + 1}`, schoolDay(addDays(today, off - 2)), 20, "published");
  }
  // Neha's open work: 7-B marks half-entered; 6-A held yesterday; 7-A coming up
  const yesterday = addDays(today, -1);
  await test("7-B", "Mathematics", "Unit Test 5", weekday(yesterday) === 0 ? addDays(today, -2) : yesterday, 20, "partial");
  await test("6-A", "Mathematics", "Unit Test 5", weekday(yesterday) === 0 ? addDays(today, -2) : yesterday, 20, "none");
  await test("7-A", "Mathematics", "Unit Test 5", schoolDay(addDays(today, 3)), 20, "none");
  await test("7-B", "English", "Class Test 3", schoolDay(addDays(today, -3)), 25, "submitted");
  await test("7-B", "Science", "Unit Test 3", schoolDay(addDays(today, 5)), 20, "none");

  console.log(`  assessments: 3 exams (${pt1.sheets + hy.sheets} papers marked), ${tests} class tests`);
}
