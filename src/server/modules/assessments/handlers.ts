import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { on } from "@/server/core/events/bus";
import { notify } from "@/server/core/notifications";
import { enrollments, subjects } from "@/server/core/academics/schema";
import { guardianLinks, students } from "@/server/core/people/schema";
import { fmtDate } from "@/lib/dates";
import { fmtMarks } from "@/lib/grades";
import { assessments, exams, marks } from "./schema";

/** Each active parent of each current student in these sections. */
async function families(tx: Tx, schoolId: string, sectionIds: string[], onlyStudents?: string[]) {
  if (!sectionIds.length) return [];
  return tx
    .select({ userId: guardianLinks.userId, studentId: students.id, firstName: students.firstName, sectionId: enrollments.sectionId })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, students.id), eq(guardianLinks.active, true)))
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        inArray(enrollments.sectionId, sectionIds),
        isNull(enrollments.toDate),
        isNull(students.deletedAt),
        onlyStudents ? inArray(students.id, onlyStudents.length ? onlyStudents : ["00000000-0000-0000-0000-000000000000"]) : undefined,
      ),
    );
}

/** Doc: DateSheetPublished → "parents alerted". Corrections update the calendar quietly. */
on("DateSheetPublished", "notifications.dateSheet", async ({ tx, schoolId }, { examId, name, papers, notify: tell }) => {
  if (!tell || !papers.length) return;
  const bySection = new Map<string, typeof papers>();
  for (const p of papers) for (const s of p.sectionIds) bySection.set(s, [...(bySection.get(s) ?? []), p]);
  for (const f of await families(tx, schoolId, [...bySection.keys()])) {
    const mine = [...bySection.get(f.sectionId)!].sort((a, b) => a.date.localeCompare(b.date));
    const first = mine[0].date;
    const last = mine.at(-1)!.date;
    await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
      audience: "family",
      type: "exams.datesheet",
      title: `${name} date sheet for ${f.firstName}`,
      hi: { title: `${f.firstName} की ${name} परीक्षा की डेट शीट`, body: `${mine.length} पेपर, ${first === last ? fmtDate(first, "dayMonth") : `${fmtDate(first, "short")} से ${fmtDate(last, "short")}`}।` },
      body: `${mine.length} ${mine.length === 1 ? "paper" : "papers"}, ${first === last ? fmtDate(first, "dayMonth") : `${fmtDate(first, "short")} to ${fmtDate(last, "short")}`}. Tap to see the dates and syllabus.`,
      link: "/family/results",
      tone: "info",
      data: { examId },
    });
  }
});

/**
 * Doc: ResultsPublished → "Parents alerted; report card generated". A test result names
 * the mark; an exam says the report card is ready (it is built when opened, from the
 * published marks). A correction after publishing tells only the families concerned.
 */
on("ResultsPublished", "notifications.results", async ({ tx, schoolId }, { examId, assessmentIds, sectionIds, corrected }) => {
  if (!assessmentIds.length) return;
  const sheets = await tx
    .select({ id: assessments.id, kind: assessments.kind, title: assessments.title, sectionId: assessments.sectionId, max: assessments.maxMarks, subject: subjects.name })
    .from(assessments)
    .innerJoin(subjects, eq(subjects.id, assessments.subjectId))
    .where(inArray(assessments.id, assessmentIds));
  const people = await families(tx, schoolId, sectionIds, corrected?.studentIds);

  if (corrected) {
    const s = sheets[0];
    for (const f of people)
      await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
        audience: "family",
        type: "marks.corrected",
        title: `Marks corrected for ${f.firstName}`,
        body: `${s.title}${s.kind === "test" ? ` (${s.subject})` : ""}: the school has updated the marks. Open Results to see them.`,
        link: examId ? `/family/results/exam/${examId}` : "/family/results",
        tone: "info",
        data: { assessmentId: s.id },
      });
    return;
  }

  if (examId) {
    const [e] = await tx.select({ name: exams.name }).from(exams).where(eq(exams.id, examId));
    for (const f of people)
      await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
        audience: "family",
        type: "results.exam",
        title: `${e?.name ?? "Exam"} results for ${f.firstName} are out`,
        body: "See the marks for every subject and download the report card.",
        hi: { title: `${f.firstName} का ${e?.name ?? "परीक्षा"} परिणाम आ गया है`, body: "हर विषय के अंक देखें और रिपोर्ट कार्ड डाउनलोड करें।" },
        link: `/family/results/exam/${examId}`,
        tone: "success",
        data: { examId },
      });
    return;
  }

  // tests: one message per test per child, with the mark
  const got = await tx.select().from(marks).where(inArray(marks.assessmentId, assessmentIds));
  for (const s of sheets)
    for (const f of people.filter((p) => p.sectionId === s.sectionId)) {
      const m = got.find((x) => x.assessmentId === s.id && x.studentId === f.studentId);
      const what = !m ? "Marks are out" : m.flag === "AB" ? `${f.firstName} was absent` : m.flag === "EX" ? `${f.firstName} was exempt` : `${f.firstName} got ${fmtMarks(m.value)}/${fmtMarks(s.max)}`;
      await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
        audience: "family",
        type: "results.test",
        title: `${s.subject} · ${s.title}`,
        body: `${what}. Tap to see the class average.`,
        link: "/family/results",
        tone: "success",
        data: { assessmentId: s.id },
      });
    }
});
