import { and, asc, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { getSettings } from "@/server/core/settings";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { academicSessions, classes, enrollments, sections, subjects, teacherAssignments } from "@/server/core/academics/schema";
import { guardianLinks, staff, students } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { schools } from "@/server/core/platform/schema";
import { attendanceTotals } from "@/server/modules/attendance/service";
import { gradeFor, percent, type GradeBand, type Template } from "@/lib/grades";
import { fullName, getScale } from "./common";
import { assessments, examPapers, exams, marks, type SheetStatus } from "./schema";

const label = (short: string, name: string) => `${short}-${name}`;

/** Sheet rows with class, subject, and how many marks are in. */
async function sheetRows(tx: Tx, schoolId: string, where: ReturnType<typeof and>) {
  const entered = tx
    .select({ assessmentId: marks.assessmentId, n: count().as("n") })
    .from(marks)
    .groupBy(marks.assessmentId)
    .as("entered");
  const strength = tx
    .select({ sectionId: enrollments.sectionId, n: count().as("strength") })
    .from(enrollments)
    .where(and(eq(enrollments.schoolId, schoolId), isNull(enrollments.toDate)))
    .groupBy(enrollments.sectionId)
    .as("strength");
  const creator = alias(users, "creator");
  return tx
    .select({
      id: assessments.id,
      kind: assessments.kind,
      examId: assessments.examId,
      title: assessments.title,
      date: assessments.date,
      maxMarks: assessments.maxMarks,
      passingMarks: assessments.passingMarks,
      syllabus: assessments.syllabus,
      status: assessments.status,
      returnNote: assessments.returnNote,
      sectionId: assessments.sectionId,
      subjectId: assessments.subjectId,
      subject: subjects.name,
      color: subjects.color,
      section: sections.name,
      short: classes.shortName,
      classOrder: classes.displayOrder,
      createdBy: creator.name,
      entered: sql<number>`coalesce(${entered.n}, 0)::int`,
      strength: sql<number>`coalesce(${strength.n}, 0)::int`,
    })
    .from(assessments)
    .innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .innerJoin(sections, eq(sections.id, assessments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .leftJoin(creator, eq(creator.id, assessments.createdBy))
    .leftJoin(entered, eq(entered.assessmentId, assessments.id))
    .leftJoin(strength, eq(strength.sectionId, assessments.sectionId))
    .where(and(eq(assessments.schoolId, schoolId), where))
    .orderBy(asc(assessments.date), asc(classes.displayOrder), asc(sections.name), asc(subjects.displayOrder));
}
export type SheetRow = Awaited<ReturnType<typeof sheetRows>>[number] & { sectionLabel: string };

/**
 * A teacher's tests and papers: marks to enter, coming up, sheets to check, and what's
 * done — only for the classes and subjects they teach (class teachers: their whole class).
 */
export async function teacherSheets(tx: Tx, schoolId: string, sessionId: string, perms: PermissionSet, today: string) {
  const settings = await getSettings(tx, schoolId);
  const mine = (r: { sectionId: string; subjectId: string }) => perms.can("marks.enter", r);
  const verifyAll = perms.sections("marks.verify") === "all";
  const checker = (r: { sectionId: string }) =>
    settings["marks.verifyStep"] && (settings["marks.verifyBy"] === "exam_coordinator" ? verifyAll : perms.can("marks.verify", { sectionId: r.sectionId }));
  const sectionIds = new Set<string>([...perms.assignments.classTeacherOf, ...perms.assignments.subjectsBySection.keys()]);
  const rows = (
    await sheetRows(
      tx,
      schoolId,
      and(
        eq(assessments.sessionId, sessionId),
        verifyAll || perms.sections("marks.enter") === "all" ? undefined : sectionIds.size ? inArray(assessments.sectionId, [...sectionIds]) : sql`false`,
        gte(assessments.date, sql`${today}::date - 120`),
      ),
    )
  ).map((r) => ({ ...r, sectionLabel: label(r.short, r.section) }));
  const enter = rows.filter((r) => mine(r));
  return {
    toEnter: enter.filter((r) => r.status === "open" && r.date <= today).reverse(),
    upcoming: enter.filter((r) => r.date > today),
    toCheck: rows.filter((r) => r.status === "submitted" && checker(r)),
    done: enter.filter((r) => r.status !== "open").reverse().slice(0, 30),
    verifyStep: settings["marks.verifyStep"],
    publishedBy: settings["marks.testResultsPublishedBy"],
  };
}

/** Every test in the session, for the office. */
export async function allTests(tx: Tx, schoolId: string, sessionId: string, opts: { sectionId?: string } = {}) {
  return (
    await sheetRows(tx, schoolId, and(eq(assessments.sessionId, sessionId), eq(assessments.kind, "test"), opts.sectionId ? eq(assessments.sectionId, opts.sectionId) : undefined))
  )
    .map((r) => ({ ...r, sectionLabel: label(r.short, r.section) }))
    .reverse();
}

/** Exams of a session with their date range and how far marks have got. */
export async function examList(tx: Tx, schoolId: string, sessionId: string) {
  const list = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.sessionId, sessionId))).orderBy(asc(exams.createdAt));
  if (!list.length) return [];
  const ids = list.map((e) => e.id);
  const [range, sheets] = await Promise.all([
    tx
      .select({ examId: examPapers.examId, from: sql<string>`min(${examPapers.date})`, to: sql<string>`max(${examPapers.date})`, papers: count() })
      .from(examPapers)
      .where(inArray(examPapers.examId, ids))
      .groupBy(examPapers.examId),
    tx
      .select({ examId: assessments.examId, status: assessments.status, n: count() })
      .from(assessments)
      .where(inArray(assessments.examId, ids))
      .groupBy(assessments.examId, assessments.status),
  ]);
  return list.map((e) => {
    const r = range.find((x) => x.examId === e.id);
    const s = sheets.filter((x) => x.examId === e.id);
    const n = (st: SheetStatus) => s.find((x) => x.status === st)?.n ?? 0;
    return {
      ...e,
      from: r?.from ?? null,
      to: r?.to ?? null,
      papers: r?.papers ?? 0,
      sheets: { total: s.reduce((a, b) => a + b.n, 0), open: n("open"), submitted: n("submitted"), verified: n("verified"), published: n("published") },
    };
  });
}

/** The completion tracker: per class, sections × papers with each sheet's state. */
export async function examProgress(tx: Tx, schoolId: string, examId: string, today: string) {
  const [e] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!e) throw Errors.notFound("Exam");
  const rows = (await sheetRows(tx, schoolId, eq(assessments.examId, e.id))).map((r) => ({ ...r, sectionLabel: label(r.short, r.section) }));
  const teachers = await tx
    .select({ sectionId: teacherAssignments.sectionId, subjectId: teacherAssignments.subjectId, name: users.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, e.sessionId), eq(teacherAssignments.status, "active")));
  const teacherOf = (sectionId: string, subjectId: string | null) => teachers.find((t) => t.sectionId === sectionId && t.subjectId === subjectId)?.name ?? null;
  type Cell = (typeof rows)[number] & { teacher: string | null; due: boolean };
  const classesMap = new Map<string, { short: string; order: number; subjects: { id: string; name: string; color: string; date: string }[]; sections: { id: string; label: string; classTeacher: string | null; cells: Map<string, Cell> }[] }>();
  for (const r of rows) {
    const c = classesMap.get(r.short) ?? { short: r.short, order: r.classOrder, subjects: [], sections: [] };
    if (!c.subjects.some((s) => s.id === r.subjectId)) c.subjects.push({ id: r.subjectId, name: r.subject, color: r.color, date: r.date });
    let s = c.sections.find((x) => x.id === r.sectionId);
    if (!s) c.sections.push((s = { id: r.sectionId, label: r.sectionLabel, classTeacher: teacherOf(r.sectionId, null), cells: new Map() }));
    s.cells.set(r.subjectId, { ...r, teacher: teacherOf(r.sectionId, r.subjectId), due: r.date <= today });
    classesMap.set(r.short, c);
  }
  const list = [...classesMap.values()].sort((a, b) => a.order - b.order);
  for (const c of list) {
    c.subjects.sort((a, b) => a.date.localeCompare(b.date));
    c.sections.sort((a, b) => a.label.localeCompare(b.label));
  }
  const count_ = (st: SheetStatus) => rows.filter((r) => r.status === st).length;
  return {
    exam: e,
    classes: list.map((c) => ({ ...c, sections: c.sections.map((s) => ({ ...s, cells: Object.fromEntries(s.cells) })) })),
    totals: { sheets: rows.length, due: rows.filter((r) => r.date <= today).length, open: count_("open"), submitted: count_("submitted"), verified: count_("verified"), published: count_("published") },
  };
}

/* ---------------------------------------------------------------- results */

type Score = { value: number | null; flag: "AB" | "EX" | null; max: number; passing: number | null };

/** % of a paper; AB counts as 0, EX and blanks are left out. */
const scorePct = (s: Score | undefined) => (!s || s.flag === "EX" || (s.value == null && s.flag !== "AB") ? null : percent(s.value ?? 0, s.max));
const passed = (s: Score | undefined) => !s || s.passing == null || s.flag === "EX" || (s.value != null && s.value >= s.passing);

/** Marks per student per paper for some sections of an exam. */
async function examScores(tx: Tx, schoolId: string, examId: string, sectionIds?: string[]) {
  const sheets = await tx
    .select({ id: assessments.id, sectionId: assessments.sectionId, subjectId: assessments.subjectId, max: assessments.maxMarks, passing: assessments.passingMarks, status: assessments.status })
    .from(assessments)
    .where(and(eq(assessments.schoolId, schoolId), eq(assessments.examId, examId), sectionIds ? inArray(assessments.sectionId, sectionIds) : undefined));
  const rows = sheets.length ? await tx.select().from(marks).where(inArray(marks.assessmentId, sheets.map((s) => s.id))) : [];
  const bySheet = new Map(sheets.map((s) => [s.id, s]));
  const scores = new Map<string, Map<string, Score>>(); // student → subject → score
  for (const m of rows) {
    const s = bySheet.get(m.assessmentId)!;
    const per = scores.get(m.studentId) ?? new Map<string, Score>();
    per.set(s.subjectId, { value: m.value, flag: m.flag, max: s.max, passing: s.passing });
    scores.set(m.studentId, per);
  }
  return { sheets, scores };
}

/** Overall % across a student's papers (AB = 0; EX papers left out of both sides). */
function overall(per: Map<string, Score> | undefined) {
  if (!per) return null;
  let got = 0;
  let max = 0;
  for (const s of per.values()) {
    if (s.flag === "EX") continue;
    got += s.value ?? 0;
    max += s.max;
  }
  return max ? { got, max, pct: percent(got, max) } : null;
}

/** Doc (admin): "results analysis" — per section and per subject, with grades. */
export async function examAnalysis(tx: Tx, schoolId: string, examId: string) {
  const [e] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!e) throw Errors.notFound("Exam");
  const { sheets, scores } = await examScores(tx, schoolId, e.id);
  const scale = await getScale(tx, schoolId);
  const secIds = [...new Set(sheets.map((s) => s.sectionId))];
  const secs = secIds.length
    ? await tx
        .select({ id: sections.id, name: sections.name, short: classes.shortName, classId: classes.id, className: classes.name, order: classes.displayOrder })
        .from(sections)
        .innerJoin(classes, eq(classes.id, sections.classId))
        .where(inArray(sections.id, secIds))
        .orderBy(asc(classes.displayOrder), asc(sections.name))
    : [];
  const subs = sheets.length ? await tx.select({ id: subjects.id, name: subjects.name, color: subjects.color, classId: subjects.classId, order: subjects.displayOrder }).from(subjects).where(inArray(subjects.id, [...new Set(sheets.map((s) => s.subjectId))])).orderBy(asc(subjects.displayOrder)) : [];
  const enrolled = secIds.length
    ? await tx
        .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId, firstName: students.firstName, lastName: students.lastName, current: sql<boolean>`${enrollments.toDate} IS NULL` })
        .from(enrollments)
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .where(and(inArray(enrollments.sectionId, secIds), eq(enrollments.sessionId, e.sessionId), isNull(students.deletedAt)))
        .then((rows) => rows.filter((r) => r.current || scores.has(r.studentId)))
    : [];
  const grades = new Map<string, number>(scale.bands.map((b) => [b.grade, 0]));
  const sectionsOut = secs.map((s) => {
    const kids = enrolled.filter((k) => k.sectionId === s.id).map((k) => ({ ...k, o: overall(scores.get(k.studentId)), per: scores.get(k.studentId) }));
    const appeared = kids.filter((k) => k.o);
    const sheetsHere = sheets.filter((x) => x.sectionId === s.id);
    const passing = appeared.filter((k) => sheetsHere.every((sh) => passed(k.per?.get(sh.subjectId))));
    for (const k of appeared) {
      const g = gradeFor(scale.bands, k.o!.pct);
      if (g) grades.set(g.grade, (grades.get(g.grade) ?? 0) + 1);
    }
    const top = [...appeared].sort((a, b) => b.o!.pct - a.o!.pct).slice(0, 3);
    return {
      id: s.id,
      label: label(s.short, s.name),
      className: s.className,
      students: kids.length,
      appeared: appeared.length,
      average: appeared.length ? Math.round((appeared.reduce((x, k) => x + k.o!.pct, 0) / appeared.length) * 10) / 10 : null,
      passPercent: appeared.length ? Math.round((passing.length / appeared.length) * 1000) / 10 : null,
      published: sheetsHere.length > 0 && sheetsHere.every((x) => x.status === "published"),
      top: top.map((k) => ({ name: fullName(k), pct: k.o!.pct })),
    };
  });
  const subjectsOut = subs.map((sub) => {
    const vals: number[] = [];
    let pass = 0;
    let sat = 0;
    for (const sh of sheets.filter((x) => x.subjectId === sub.id)) {
      for (const k of enrolled.filter((x) => x.sectionId === sh.sectionId)) {
        const sc = scores.get(k.studentId)?.get(sub.id);
        const p = scorePct(sc);
        if (p == null) continue;
        vals.push(p);
        sat++;
        if (passed(sc)) pass++;
      }
    }
    const cls = secs.find((s) => s.classId === sub.classId);
    return {
      id: sub.id,
      name: sub.name,
      color: sub.color,
      className: cls?.className ?? "",
      classOrder: cls?.order ?? 0,
      average: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
      highest: vals.length ? Math.max(...vals) : null,
      lowest: vals.length ? Math.min(...vals) : null,
      passPercent: sat ? Math.round((pass / sat) * 1000) / 10 : null,
    };
  });
  subjectsOut.sort((a, b) => a.classOrder - b.classOrder || a.name.localeCompare(b.name));
  return { exam: e, sections: sectionsOut, subjects: subjectsOut, grades: [...grades.entries()].map(([grade, n]) => ({ grade, n })), scale };
}

/* ------------------------------------------------- one child's results */

async function enrollmentIn(tx: Tx, schoolId: string, studentId: string, sessionId: string) {
  const [enr] = await tx
    .select({ sectionId: enrollments.sectionId, rollNumber: enrollments.rollNumber, classId: sections.classId, section: sections.name, short: classes.shortName, className: classes.name })
    .from(enrollments)
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId), eq(enrollments.sessionId, sessionId)))
    .orderBy(desc(enrollments.fromDate))
    .limit(1);
  return enr ?? null;
}

/** Exams whose results are out for a section (every paper published), in date order. */
async function publishedExams(tx: Tx, schoolId: string, sessionId: string, sectionId: string) {
  const rows = await tx
    .select({ examId: assessments.examId, from: sql<string>`min(${assessments.date})`, total: count(), out: sql<number>`count(*) FILTER (WHERE ${assessments.status} = 'published')::int` })
    .from(assessments)
    .where(and(eq(assessments.schoolId, schoolId), eq(assessments.sessionId, sessionId), eq(assessments.sectionId, sectionId), eq(assessments.kind, "exam_paper")))
    .groupBy(assessments.examId);
  const out = rows.filter((r) => r.total > 0 && r.out === r.total).sort((a, b) => a.from.localeCompare(b.from));
  if (!out.length) return [];
  const list = await tx.select().from(exams).where(inArray(exams.id, out.map((r) => r.examId!)));
  return out.map((r) => list.find((e) => e.id === r.examId)!);
}

/**
 * The Results tab: what's coming up (tests and papers), each published test with the
 * child's mark and the class average, and each exam whose results are out.
 */
export async function studentResults(tx: Tx, schoolId: string, studentId: string, sessionId: string, today: string) {
  const enr = await enrollmentIn(tx, schoolId, studentId, sessionId);
  if (!enr) return null;
  const scale = await getScale(tx, schoolId);
  const sheets = await tx
    .select({
      id: assessments.id,
      kind: assessments.kind,
      examId: assessments.examId,
      title: assessments.title,
      date: assessments.date,
      startTime: assessments.startTime,
      endTime: assessments.endTime,
      max: assessments.maxMarks,
      passing: assessments.passingMarks,
      syllabus: assessments.syllabus,
      status: assessments.status,
      publishedAt: assessments.publishedAt,
      subjectId: subjects.id,
      subject: subjects.name,
      color: subjects.color,
    })
    .from(assessments)
    .innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .where(and(eq(assessments.schoolId, schoolId), eq(assessments.sessionId, sessionId), eq(assessments.sectionId, enr.sectionId)))
    .orderBy(asc(assessments.date), asc(assessments.startTime));
  const publishedIds = sheets.filter((s) => s.status === "published").map((s) => s.id);
  const [mine, averages] = publishedIds.length
    ? await Promise.all([
        tx.select().from(marks).where(and(inArray(marks.assessmentId, publishedIds), eq(marks.studentId, studentId))),
        tx
          .select({ assessmentId: marks.assessmentId, avg: sql<number>`round(avg(${marks.value}), 1)::float` })
          .from(marks)
          .where(and(inArray(marks.assessmentId, publishedIds), sql`${marks.value} IS NOT NULL`))
          .groupBy(marks.assessmentId),
      ])
    : [[], []];
  const markOf = new Map(mine.map((m) => [m.assessmentId, m]));
  const avgOf = new Map(averages.map((a) => [a.assessmentId, a.avg]));
  const examRows = await tx.select({ id: exams.id, name: exams.name, status: exams.status }).from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.sessionId, sessionId)));
  const examName = new Map(examRows.map((e) => [e.id, e.name]));
  const withMark = (s: (typeof sheets)[number]) => {
    const m = markOf.get(s.id);
    const pct = m && m.value != null ? percent(m.value, s.max) : null;
    return { ...s, value: m?.value ?? null, flag: m?.flag ?? null, percent: pct, grade: gradeFor(scale.bands, pct)?.grade ?? null, classAverage: avgOf.get(s.id) ?? null };
  };
  const out = await publishedExams(tx, schoolId, sessionId, enr.sectionId);
  const examsOut = out.map((e) => {
    const papers = sheets.filter((s) => s.examId === e.id).map(withMark);
    const scored = papers.filter((p) => p.flag !== "EX");
    const got = scored.reduce((a, p) => a + (p.value ?? 0), 0);
    const max = scored.reduce((a, p) => a + p.max, 0);
    const pct = max ? percent(got, max) : null;
    return { id: e.id, name: e.name, papers, got, max, percent: pct, grade: gradeFor(scale.bands, pct)?.grade ?? null, publishedAt: papers[0]?.publishedAt ?? null };
  });
  // date sheets the parent should see: scheduled exams with papers for this class
  const dateSheets = examRows
    .filter((e) => e.status !== "draft" && !out.some((o) => o.id === e.id))
    .map((e) => ({ id: e.id, name: e.name, papers: sheets.filter((s) => s.examId === e.id) }))
    .filter((e) => e.papers.length);
  return {
    section: { id: enr.sectionId, label: label(enr.short, enr.section), className: enr.className },
    upcoming: sheets.filter((s) => s.date >= today && s.status !== "published").map((s) => ({ ...s, examName: s.examId ? (examName.get(s.examId) ?? null) : null })),
    tests: sheets.filter((s) => s.kind === "test" && s.status === "published").map(withMark).reverse(),
    exams: examsOut.reverse(),
    dateSheets,
  };
}
export type StudentResults = NonNullable<Awaited<ReturnType<typeof studentResults>>>;

/* -------------------------------------------------------------- report card */

export type ReportCard = Awaited<ReturnType<typeof reportCardData>>;

/**
 * Everything a report card shows "as of" one exam: that exam and the earlier ones of the
 * session, each subject's marks, a weighted total by the exams' weights, grades from the
 * school's scale and the session's attendance.
 */
export async function reportCardData(tx: Tx, schoolId: string, studentId: string, examId: string) {
  const [target] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!target) throw Errors.notFound("Exam");
  const enr = await enrollmentIn(tx, schoolId, studentId, target.sessionId);
  if (!enr) throw Errors.notFound("Report card");
  const list = await publishedExams(tx, schoolId, target.sessionId, enr.sectionId);
  const idx = list.findIndex((e) => e.id === target.id);
  if (idx < 0) throw Errors.conflict("NOT_PUBLISHED", `${target.name} results aren't out for this class yet.`);
  const included = list.slice(0, idx + 1);

  const [[school], [session], [student], settings, scale] = await Promise.all([
    tx.select().from(schools).where(eq(schools.id, schoolId)),
    tx.select().from(academicSessions).where(eq(academicSessions.id, target.sessionId)),
    tx.select().from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, studentId))),
    getSettings(tx, schoolId),
    getScale(tx, schoolId),
  ]);
  const parents = await tx
    .select({ relation: guardianLinks.relation, name: sql<string>`coalesce(${guardianLinks.guardianName}, ${users.name})` })
    .from(guardianLinks)
    .innerJoin(users, eq(users.id, guardianLinks.userId))
    .where(and(eq(guardianLinks.studentId, studentId)));
  const [classTeacher] = await tx
    .select({ name: users.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(teacherAssignments.sectionId, enr.sectionId), isNull(teacherAssignments.subjectId), eq(teacherAssignments.status, "active")));

  const perExam = await Promise.all(included.map((e) => examScores(tx, schoolId, e.id, [enr.sectionId])));
  const subjectIds = [...new Set(perExam.flatMap((p) => p.sheets.map((s) => s.subjectId)))];
  const subs = subjectIds.length
    ? await tx.select({ id: subjects.id, name: subjects.name }).from(subjects).where(inArray(subjects.id, subjectIds)).orderBy(asc(subjects.displayOrder), asc(subjects.name))
    : [];
  const weights = included.map((e) => e.weight);
  const equal = weights.every((w) => w === 0);

  const rows = subs.map((sub) => {
    const cells = included.map((e, i) => {
      const sheet = perExam[i].sheets.find((s) => s.subjectId === sub.id);
      if (!sheet) return null;
      const sc = perExam[i].scores.get(studentId)?.get(sub.id) ?? { value: null, flag: null, max: sheet.max, passing: sheet.passing };
      const pct = scorePct(sc);
      return { ...sc, pct, grade: gradeFor(scale.bands, pct)?.grade ?? null, passed: passed(sc) };
    });
    let wsum = 0;
    let acc = 0;
    cells.forEach((c, i) => {
      if (!c || c.pct == null) return;
      const w = equal ? 1 : weights[i];
      wsum += w;
      acc += c.pct * w;
    });
    const final = wsum ? Math.round((acc / wsum) * 10) / 10 : null;
    const last = cells.at(-1);
    const passPct = last && last.passing != null ? percent(last.passing, last.max) : null;
    return { subject: sub.name, cells, final, grade: gradeFor(scale.bands, final)?.grade ?? null, passed: final == null || passPct == null || final >= passPct };
  });

  const totals = included.map((_, i) => {
    let got = 0;
    let max = 0;
    for (const r of rows) {
      const c = r.cells[i];
      if (!c || c.flag === "EX") continue;
      got += c.value ?? 0;
      max += c.max;
    }
    const pct = max ? percent(got, max) : null;
    return { got, max, pct, grade: gradeFor(scale.bands, pct)?.grade ?? null };
  });
  const finals = rows.map((r) => r.final).filter((f): f is number => f != null);
  const finalPct = finals.length ? Math.round((finals.reduce((a, b) => a + b, 0) / finals.length) * 10) / 10 : null;
  const att = (await attendanceTotals(tx, schoolId, { sessionId: target.sessionId, studentIds: [studentId] })).get(studentId);
  const weak = rows.filter((r) => !r.passed).map((r) => r.subject);
  const template = settings["marks.reportCardTemplate"] as Template;

  return {
    template,
    sectionId: enr.sectionId,
    school: {
      name: school!.name,
      board: school!.board,
      address: [school!.addressLine, school!.city, school!.state, school!.pincode].filter(Boolean).join(", "),
      phone: school!.phone,
      email: school!.email,
      logoKey: settings["branding.logoKey"] || null,
      brandColor: school!.brandColor,
    },
    session: session!.name,
    student: {
      id: student!.id,
      name: fullName(student!),
      admissionNo: student!.admissionNo,
      dateOfBirth: student!.dateOfBirth,
      rollNumber: enr.rollNumber,
      classLabel: label(enr.short, enr.section),
      className: enr.className,
      father: parents.find((p) => p.relation === "father")?.name ?? null,
      mother: parents.find((p) => p.relation === "mother")?.name ?? null,
    },
    exams: included.map((e) => ({ id: e.id, name: e.name, weight: equal ? Math.round(100 / included.length) : e.weight })),
    rows,
    totals,
    final: { pct: finalPct, grade: gradeFor(scale.bands, finalPct) as GradeBand | null },
    result: rows.some((r) => r.cells.some((c) => c?.passing != null)) ? (weak.length ? { passed: false, weak } : { passed: true, weak: [] }) : null,
    attendance: att ? { present: att.present + att.late, days: att.days, percent: att.percent } : null,
    classTeacher: classTeacher?.name ?? null,
    scale,
    asOf: target.name,
    /** more than one exam: the weighted total column is shown */
    cumulative: included.length > 1,
  };
}

/** Exams with results out for a student — what the report-card buttons list. */
export async function reportCardsFor(tx: Tx, schoolId: string, studentId: string, sessionId: string) {
  const enr = await enrollmentIn(tx, schoolId, studentId, sessionId);
  if (!enr) return [];
  return (await publishedExams(tx, schoolId, sessionId, enr.sectionId)).map((e) => ({ id: e.id, name: e.name }));
}

/** Students of a section with the exams they have report cards for (office and class teacher). */
export async function sectionReportCards(tx: Tx, schoolId: string, sectionId: string) {
  const [s] = await tx
    .select({ sessionId: sections.sessionId, name: sections.name, short: classes.shortName })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, sectionId)));
  if (!s) throw Errors.notFound("Class");
  const examsOut = await publishedExams(tx, schoolId, s.sessionId, sectionId);
  const kids = await tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNumber: enrollments.rollNumber })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.sectionId, sectionId), isNull(students.deletedAt)))
    .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName));
  return { label: label(s.short, s.name), exams: examsOut.map((e) => ({ id: e.id, name: e.name })), students: kids.map((k) => ({ ...k, name: fullName(k) })) };
}

/** Sections with at least one exam whose results are fully out, for the report cards picker. */
export async function sectionsWithResults(tx: Tx, schoolId: string, sessionId: string) {
  const rows = await tx
    .select({ sectionId: assessments.sectionId, examId: assessments.examId, total: count(), out: sql<number>`count(*) FILTER (WHERE ${assessments.status} = 'published')::int` })
    .from(assessments)
    .where(and(eq(assessments.schoolId, schoolId), eq(assessments.sessionId, sessionId), eq(assessments.kind, "exam_paper")))
    .groupBy(assessments.sectionId, assessments.examId);
  return new Set(rows.filter((r) => r.total > 0 && r.out === r.total).map((r) => r.sectionId));
}

/**
 * Sections and subjects someone may set a test for: the office sees every class, a teacher
 * the subjects they teach (class teachers: every subject of their class).
 */
export async function testChoices(tx: Tx, schoolId: string, sessionId: string, perms: PermissionSet) {
  const rows = await tx
    .select({ sectionId: sections.id, section: sections.name, short: classes.shortName, classId: classes.id, order: classes.displayOrder, subjectId: subjects.id, subject: subjects.name, color: subjects.color })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(subjects, and(eq(subjects.classId, sections.classId), eq(subjects.sessionId, sections.sessionId)))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, sessionId)))
    .orderBy(asc(classes.displayOrder), asc(sections.name), asc(subjects.displayOrder), asc(subjects.name));
  const out: { id: string; label: string; subjects: { id: string; name: string; color: string }[] }[] = [];
  for (const r of rows) {
    if (!perms.can("tests.create", { sectionId: r.sectionId, subjectId: r.subjectId })) continue;
    let s = out.find((x) => x.id === r.sectionId);
    if (!s) out.push((s = { id: r.sectionId, label: label(r.short, r.section), subjects: [] }));
    s.subjects.push({ id: r.subjectId, name: r.subject, color: r.color });
  }
  return out;
}

/** Every student's marks in every paper of an exam, one block per section (Excel export). */
export async function examMarksheet(tx: Tx, schoolId: string, examId: string) {
  const [e] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!e) throw Errors.notFound("Exam");
  const { sheets, scores } = await examScores(tx, schoolId, e.id);
  const scale = await getScale(tx, schoolId);
  const secIds = [...new Set(sheets.map((s) => s.sectionId))];
  if (!secIds.length) return { exam: e, sections: [] };
  const [secs, subs, kids] = await Promise.all([
    tx
      .select({ id: sections.id, name: sections.name, short: classes.shortName })
      .from(sections)
      .innerJoin(classes, eq(classes.id, sections.classId))
      .where(inArray(sections.id, secIds))
      .orderBy(asc(classes.displayOrder), asc(sections.name)),
    tx.select({ id: subjects.id, name: subjects.name }).from(subjects).where(inArray(subjects.id, [...new Set(sheets.map((s) => s.subjectId))])).orderBy(asc(subjects.displayOrder), asc(subjects.name)),
    tx
      .select({ id: students.id, sectionId: enrollments.sectionId, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNumber: enrollments.rollNumber, current: sql<boolean>`${enrollments.toDate} IS NULL` })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(inArray(enrollments.sectionId, secIds), eq(enrollments.sessionId, e.sessionId), isNull(students.deletedAt)))
      .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName)),
  ]);
  return {
    exam: e,
    sections: secs.map((s) => {
      const here = sheets.filter((x) => x.sectionId === s.id);
      const papers = subs.filter((sub) => here.some((x) => x.subjectId === sub.id)).map((sub) => ({ ...sub, max: here.find((x) => x.subjectId === sub.id)!.max }));
      return {
        label: label(s.short, s.name),
        status: here.every((x) => x.status === "published") ? "Published" : "Not published",
        papers,
        students: kids
          .filter((k) => k.sectionId === s.id && (k.current || scores.has(k.id)))
          .map((k) => {
            const per = scores.get(k.id);
            const o = overall(per);
            const allPassed = here.every((sh) => passed(per?.get(sh.subjectId)));
            return {
              name: fullName(k),
              admissionNo: k.admissionNo,
              rollNumber: k.rollNumber,
              marks: papers.map((p) => {
                const sc = per?.get(p.id);
                return sc ? (sc.flag ?? sc.value) : null;
              }),
              got: o?.got ?? null,
              max: o?.max ?? null,
              pct: o?.pct ?? null,
              grade: gradeFor(scale.bands, o?.pct ?? null)?.grade ?? null,
              result: o ? (allPassed ? "Pass" : "Needs improvement") : null,
            };
          }),
      };
    }),
  };
}
export type ExamMarksheet = Awaited<ReturnType<typeof examMarksheet>>;
