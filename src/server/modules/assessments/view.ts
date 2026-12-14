import type { MarksSheet } from "./marks";
import type { SheetRow, StudentResults } from "./results";

/** REST shapes for the mobile apps: stable, camelCase, nothing internal. */

export const sheetRowView = (r: SheetRow) => ({
  id: r.id,
  kind: r.kind,
  examId: r.examId,
  title: r.title,
  date: r.date,
  maxMarks: r.maxMarks,
  status: r.status,
  returnNote: r.returnNote,
  subject: { id: r.subjectId, name: r.subject, color: r.color },
  section: { id: r.sectionId, label: r.sectionLabel },
  entered: r.entered,
  strength: r.strength,
});

export const sheetView = (s: MarksSheet) => {
  const a = s.assessment;
  return {
    id: a.id,
    kind: a.kind,
    title: a.title,
    exam: a.exam,
    subject: a.subject,
    section: { id: a.sectionId, label: a.sectionLabel },
    date: a.date,
    startTime: a.startTime,
    endTime: a.endTime,
    maxMarks: a.maxMarks,
    passingMarks: a.passingMarks,
    syllabus: a.syllabus,
    status: a.status,
    returnNote: s.returned,
    reason: s.reason,
    can: { edit: s.rights.edit, submit: s.rights.submit, verify: s.rights.verify, sendBack: s.rights.sendBack, publish: s.rights.publish, editPublished: s.rights.editPublished },
    students: s.students.map((x) => ({ id: x.id, name: x.name, rollNumber: x.rollNumber, value: x.value, flag: x.flag })),
    counts: s.counts,
    stats: s.stats,
  };
};

const mark = (m: { value: number | null; flag: "AB" | "EX" | null; max: number; percent: number | null; grade: string | null; classAverage: number | null }) => ({
  value: m.value,
  flag: m.flag,
  maxMarks: m.max,
  percent: m.percent,
  grade: m.grade,
  classAverage: m.classAverage,
});

export const resultsView = (r: StudentResults, studentId: string) => ({
  section: r.section,
  upcoming: r.upcoming.map((u) => ({ id: u.id, kind: u.kind, title: u.title, exam: u.examName, subject: { name: u.subject, color: u.color }, date: u.date, startTime: u.startTime, endTime: u.endTime, maxMarks: u.max, syllabus: u.syllabus })),
  dateSheets: r.dateSheets.map((e) => ({
    examId: e.id,
    name: e.name,
    papers: e.papers.map((p) => ({ subject: { name: p.subject, color: p.color }, date: p.date, startTime: p.startTime, endTime: p.endTime, maxMarks: p.max, syllabus: p.syllabus })),
  })),
  tests: r.tests.map((t) => ({ id: t.id, title: t.title, subject: { name: t.subject, color: t.color }, date: t.date, publishedAt: t.publishedAt, ...mark(t) })),
  exams: r.exams.map((e) => ({
    id: e.id,
    name: e.name,
    got: e.got,
    max: e.max,
    percent: e.percent,
    grade: e.grade,
    publishedAt: e.publishedAt,
    reportCardUrl: `/api/family/v1/students/${studentId}/reportcards/${e.id}`,
    papers: e.papers.map((p) => ({ subject: { name: p.subject, color: p.color }, date: p.date, ...mark(p) })),
  })),
});
