import {
  type ClassResults,
  type GradeBand,
  type MarkFlag,
  SCALE_TEMPLATES,
  type Score,
  type StudentResult,
  examTotal,
  gradeFor,
  passedPaper,
  scorePercent,
  sectionLabel,
} from "@erp/contracts";
import { Errors } from "../common/errors";
import type { Tx } from "../db/db.module";

/*
 * Results as the exam office, families and report cards all see them: the
 * school's grading scale, a section's students, and a class's marks with
 * totals, grades, averages and the highest in each paper.
 */

export type ExamRow = { id: string; name: string; weight: number; sessionId: string; datesheetSentAt: Date | null };
export type Pupil = { id: string; name: string; admissionNo: string; rollNo: number | null };

const byRoll = (a: Pupil, b: Pupil) => (a.rollNo ?? 1e9) - (b.rollNo ?? 1e9) || a.name.localeCompare(b.name);

/** The school's grading scale, or the CBSE one until it sets its own. */
export async function gradingOf(tx: Tx, schoolId: string): Promise<{ name: string; bands: GradeBand[]; custom: boolean }> {
  const row = await tx.gradingScale.findFirst({ where: { schoolId } });
  if (row) return { name: row.name, bands: row.bands as GradeBand[], custom: true };
  return { name: SCALE_TEMPLATES.cbse.name, bands: SCALE_TEMPLATES.cbse.bands.map((b) => ({ ...b })), custom: false };
}

/** The students on a section's sheet: this year's students of the section, and anyone already marked on it. */
export async function pupilsOf(tx: Tx, schoolId: string, sessionId: string, sectionId: string, marked: string[] = []): Promise<Pupil[]> {
  const enrolled = await tx.enrolment.findMany({
    where: { schoolId, sessionId, sectionId, status: { not: "left" }, student: { status: "active" } },
    select: { rollNo: true, student: { select: { id: true, name: true, admissionNo: true } } },
  });
  const out: Pupil[] = enrolled.map((e) => ({ id: e.student.id, name: e.student.name, admissionNo: e.student.admissionNo, rollNo: e.rollNo }));
  const missing = marked.filter((id) => !out.some((p) => p.id === id));
  if (missing.length) {
    const others = await tx.student.findMany({ where: { schoolId, id: { in: missing } }, select: { id: true, name: true, admissionNo: true } });
    out.push(...others.map((s) => ({ ...s, rollNo: null })));
  }
  return out.sort(byRoll);
}

/** Every student's marks in a class for an exam, with totals and grades. */
export async function classResultsOf(tx: Tx, schoolId: string, e: ExamRow, classId: string, sectionIds?: string[]): Promise<ClassResults> {
  const k = await tx.schoolClass.findFirst({
    where: { id: classId, schoolId, sessionId: e.sessionId },
    select: { id: true, name: true, sections: { select: { id: true, name: true } } },
  });
  if (!k) throw Errors.notFound("Class");
  const sections = k.sections.filter((s) => !sectionIds || sectionIds.includes(s.id));
  const papers = await tx.examPaper.findMany({
    where: { schoolId, examId: e.id, classId: k.id },
    orderBy: [{ date: "asc" }, { startsAt: "asc" }, { subject: { name: "asc" } }],
    include: {
      subject: { select: { id: true, name: true } },
      sheets: { where: { sectionId: { in: sections.map((s) => s.id) } }, include: { marks: { select: { studentId: true, value: true, flag: true } } } },
    },
  });
  const { bands, name: scaleName } = await gradingOf(tx, schoolId);
  const release = await tx.examRelease.findFirst({ where: { schoolId, examId: e.id, classId: k.id } });
  const students: StudentResult[] = [];
  const waiting: ClassResults["waiting"] = [];
  for (const sec of sections) {
    const marked = papers.flatMap((p) => p.sheets.filter((s) => s.sectionId === sec.id).flatMap((s) => s.marks.map((m) => m.studentId)));
    const pupils = await pupilsOf(tx, schoolId, e.sessionId, sec.id, [...new Set(marked)]);
    const label = sectionLabel(k.name, sec.name);
    for (const p of papers) {
      const sh = p.sheets.find((s) => s.sectionId === sec.id);
      if (sh && sh.status !== "checked" && sh.status !== "published") waiting.push({ section: label, subject: p.subject.name, status: sh.status });
    }
    for (const pupil of pupils) {
      const scores = papers.map((p) => {
        const m = p.sheets.find((s) => s.sectionId === sec.id)?.marks.find((x) => x.studentId === pupil.id);
        return { value: m?.value ?? null, flag: (m?.flag as MarkFlag | null) ?? null, max: p.maxMarks, pass: p.passMarks } satisfies Score;
      });
      const t = examTotal(scores);
      students.push({
        student: { id: pupil.id, name: pupil.name, admissionNo: pupil.admissionNo, rollNo: pupil.rollNo, section: label },
        subjects: papers.map((p, i) => {
          const pct = scorePercent(scores[i]);
          return {
            subject: p.subject,
            value: scores[i]!.value,
            flag: scores[i]!.flag,
            max: p.maxMarks,
            percent: pct,
            grade: gradeFor(bands, pct)?.grade ?? null,
            passed: passedPaper(scores[i]),
          };
        }),
        total: t.total,
        max: t.max,
        percent: t.percent,
        grade: gradeFor(bands, t.percent)?.grade ?? null,
        passed: t.passed,
      });
    }
  }
  return {
    exam: { id: e.id, name: e.name },
    class: { id: k.id, name: k.name },
    papers: papers.map((p, i) => {
      const vals = students
        .map((s) => s.subjects[i]!)
        .filter((s) => s.flag !== "exempt" && (s.value != null || s.flag === "absent"))
        .map((s) => s.value ?? 0);
      return {
        id: p.id,
        subject: p.subject,
        maxMarks: p.maxMarks,
        average: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
        highest: vals.length ? Math.max(...vals) : null,
      };
    }),
    students,
    released: release ? { at: release.publishedAt.toISOString(), by: release.publishedByName } : null,
    waiting,
    scale: scaleName,
  };
}
