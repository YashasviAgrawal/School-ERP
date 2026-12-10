import { and, asc, count, eq, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { emit } from "@/server/core/events/emit";
import { ensureWritable, record, type AcademicActor } from "@/server/core/academics/common";
import { academicSessions, classes, sections, subjects } from "@/server/core/academics/schema";
import { fmtDate } from "@/lib/dates";
import { clock12, overlaps } from "@/lib/timetable";
import { fmtMarks } from "@/lib/grades";
import { assessments, examPapers, exams, marks } from "./schema";

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.")
  .nullish()
  .or(z.literal("").transform(() => null));

export const examInput = z.object({
  id: z.string().uuid().optional(),
  sessionId: z.string().uuid(),
  name: z.string().trim().min(2, "Name the exam, like “Half-yearly”.").max(40),
  classIds: z.array(z.string().uuid()).min(1, "Pick the classes this exam covers."),
  weight: z.coerce.number().int().min(0, "Weight is a percentage from 0 to 100.").max(100, "Weight is a percentage from 0 to 100."),
});
export type ExamInput = z.input<typeof examInput>;

export const paperInput = z.object({
  subjectId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date for every paper."),
  startTime: time,
  endTime: time,
  maxMarks: z.coerce.number().positive("Maximum marks must be more than 0.").max(1000),
  passingMarks: z.coerce.number().min(0).nullish(),
  syllabus: z.string().trim().max(500).nullish(),
});
export type PaperInput = z.input<typeof paperInput>;

async function loadExam(tx: Tx, schoolId: string, examId: string) {
  const [e] = await tx.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.id, examId)));
  if (!e) throw Errors.notFound("Exam");
  return e;
}

async function marksEntered(tx: Tx, where: SQL | undefined) {
  const [{ n }] = await tx.select({ n: count() }).from(marks).innerJoin(assessments, eq(assessments.id, marks.assessmentId)).where(where);
  return n;
}

export async function saveExam(tx: Tx, actor: AcademicActor, raw: ExamInput) {
  const input = parseInput(examInput, raw);
  await ensureWritable(tx, actor, input.sessionId);
  const known = await tx.select({ id: classes.id }).from(classes).where(and(eq(classes.schoolId, actor.schoolId), inArray(classes.id, input.classIds)));
  if (known.length !== new Set(input.classIds).size) throw Errors.validation("One of the classes no longer exists.");
  const [dup] = await tx
    .select({ id: exams.id })
    .from(exams)
    .where(and(eq(exams.sessionId, input.sessionId), sql`lower(${exams.name}) = lower(${input.name})`, input.id ? sql`${exams.id} <> ${input.id}` : undefined));
  if (dup) throw Errors.conflict("DUPLICATE", `There is already an exam called “${input.name}” this session.`);

  if (!input.id) {
    const [row] = await tx
      .insert(exams)
      .values({ schoolId: actor.schoolId, sessionId: input.sessionId, name: input.name, classIds: [...new Set(input.classIds)], weight: input.weight })
      .returning({ id: exams.id });
    await record(tx, actor, "exams.created", `Created the exam “${input.name}” (weight ${input.weight}%)`, { entity: "exam", entityId: row.id, after: input });
    return { id: row.id };
  }

  const before = await loadExam(tx, actor.schoolId, input.id);
  if (before.sessionId !== input.sessionId) throw Errors.validation("An exam can't move to another session.");
  const dropped = before.classIds.filter((c) => !input.classIds.includes(c));
  if (dropped.length) {
    const n = await marksEntered(
      tx,
      and(eq(assessments.examId, before.id), inArray(assessments.sectionId, tx.select({ id: sections.id }).from(sections).where(inArray(sections.classId, dropped)))),
    );
    if (n) throw Errors.conflict("IN_USE", "Marks are already entered for a class you removed. Keep the class, or clear its marks first.");
    await tx.delete(examPapers).where(and(eq(examPapers.examId, before.id), inArray(examPapers.classId, dropped)));
  }
  await tx.update(exams).set({ name: input.name, classIds: [...new Set(input.classIds)], weight: input.weight }).where(eq(exams.id, before.id));
  if (before.status !== "draft") await resend(tx, actor.schoolId, before.id, { notify: false });
  await record(tx, actor, "exams.updated", `Updated the exam “${input.name}”`, {
    entity: "exam",
    entityId: before.id,
    before: { name: before.name, classIds: before.classIds, weight: before.weight },
    after: { name: input.name, classIds: input.classIds, weight: input.weight },
  });
  return { id: before.id };
}

export async function deleteExam(tx: Tx, actor: AcademicActor, examId: string) {
  const e = await loadExam(tx, actor.schoolId, examId);
  await ensureWritable(tx, actor, e.sessionId);
  if (await marksEntered(tx, eq(assessments.examId, e.id))) throw Errors.conflict("IN_USE", "Marks are already entered for this exam, so it can't be deleted.");
  const papers = await tx.select({ id: examPapers.id }).from(examPapers).where(eq(examPapers.examId, e.id));
  await tx.delete(exams).where(eq(exams.id, e.id));
  if (e.status !== "draft" && papers.length)
    await emit(tx, actor.schoolId, "DateSheetPublished", { examId: e.id, name: e.name, papers: [], removedPaperIds: papers.map((p) => p.id), notify: false });
  await record(tx, actor, "exams.deleted", `Deleted the exam “${e.name}”`, { entity: "exam", entityId: e.id, before: { name: e.name } });
}

/**
 * Replace one class's rows of the date sheet. Papers dropped from a published sheet
 * are removed only if no marks are in yet; sections' papers follow the changes.
 */
export async function saveDateSheet(tx: Tx, actor: AcademicActor, examId: string, classId: string, rawRows: PaperInput[]) {
  const e = await loadExam(tx, actor.schoolId, examId);
  const session = await ensureWritable(tx, actor, e.sessionId);
  if (!e.classIds.includes(classId)) throw Errors.validation("This exam doesn't cover that class. Add the class to the exam first.");
  const rows = rawRows.map((r) => parseInput(paperInput, r));
  const subs = await tx
    .select({ id: subjects.id, name: subjects.name })
    .from(subjects)
    .where(and(eq(subjects.schoolId, actor.schoolId), eq(subjects.sessionId, e.sessionId), eq(subjects.classId, classId)));
  const subName = new Map(subs.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  for (const r of rows) {
    const name = subName.get(r.subjectId);
    if (!name) throw Errors.validation("One of the subjects isn't taught in this class.");
    if (seen.has(r.subjectId)) throw Errors.validation(`${name} is listed twice.`);
    seen.add(r.subjectId);
    if (r.date < session.startDate || r.date > session.endDate) throw Errors.validation(`${name}: pick a date inside the session.`);
    if ((r.startTime && !r.endTime) || (!r.startTime && r.endTime)) throw Errors.validation(`${name}: give both a start and an end time, or neither.`);
    if (r.startTime && r.endTime && r.endTime <= r.startTime) throw Errors.validation(`${name}: the paper must end after it starts.`);
    if (r.passingMarks != null && r.passingMarks > r.maxMarks) throw Errors.validation(`${name}: passing marks can't be more than the maximum.`);
  }
  // two papers for the same class can't be at the same time on the same day
  for (const [i, a] of rows.entries())
    for (const b of rows.slice(i + 1))
      if (a.date === b.date && (!a.startTime || !b.startTime || overlaps({ start: a.startTime, end: a.endTime! }, { start: b.startTime, end: b.endTime! })))
        throw Errors.validation(
          `${subName.get(a.subjectId)} and ${subName.get(b.subjectId)} are both on ${fmtDate(a.date, "dayMonth")}${a.startTime && b.startTime ? ` at ${clock12(a.startTime)}` : ""}. Give them different times.`,
        );

  const existing = await tx.select().from(examPapers).where(and(eq(examPapers.examId, e.id), eq(examPapers.classId, classId)));
  const keep = new Set(rows.map((r) => r.subjectId));
  const gone = existing.filter((p) => !keep.has(p.subjectId));
  if (gone.length) {
    const n = await marksEntered(tx, inArray(assessments.paperId, gone.map((p) => p.id)));
    if (n) throw Errors.conflict("IN_USE", `Marks are already entered for ${gone.map((p) => subName.get(p.subjectId)).join(", ")}, so it can't be taken off the date sheet.`);
    await tx.delete(examPapers).where(inArray(examPapers.id, gone.map((p) => p.id)));
  }
  for (const r of rows) {
    const values = { date: r.date, startTime: r.startTime ?? null, endTime: r.endTime ?? null, maxMarks: r.maxMarks, passingMarks: r.passingMarks ?? null, syllabus: r.syllabus || null };
    const before = existing.find((p) => p.subjectId === r.subjectId);
    if (before) {
      if (before.maxMarks !== r.maxMarks) {
        const [{ top }] = await tx
          .select({ top: sql<number | null>`max(${marks.value})` })
          .from(marks)
          .innerJoin(assessments, eq(assessments.id, marks.assessmentId))
          .where(eq(assessments.paperId, before.id));
        if (top != null && Number(top) > r.maxMarks)
          throw Errors.validation(`${subName.get(r.subjectId)}: someone already has ${fmtMarks(Number(top))}, which is more than ${fmtMarks(r.maxMarks)}.`);
      }
      await tx.update(examPapers).set(values).where(eq(examPapers.id, before.id));
    } else {
      await tx.insert(examPapers).values({ schoolId: actor.schoolId, examId: e.id, classId, subjectId: r.subjectId, ...values });
    }
  }
  if (e.status !== "draft") await resend(tx, actor.schoolId, e.id, { notify: false, removed: gone.map((p) => p.id) });
  const [c] = await tx.select({ name: classes.name }).from(classes).where(eq(classes.id, classId));
  await record(tx, actor, "exams.datesheet_saved", `Saved the ${e.name} date sheet for ${c?.name ?? "a class"} (${rows.length} papers)`, {
    entity: "exam",
    entityId: e.id,
    before: existing.map((p) => ({ subject: subName.get(p.subjectId), date: p.date, max: p.maxMarks })),
    after: rows.map((r) => ({ subject: subName.get(r.subjectId), date: r.date, max: r.maxMarks })),
  });
  return { papers: rows.length, removed: gone.length };
}

/** Copy one class's date sheet to other classes, matching subjects by name. */
export async function copyDateSheet(tx: Tx, actor: AcademicActor, examId: string, fromClassId: string, toClassIds: string[]) {
  const e = await loadExam(tx, actor.schoolId, examId);
  const from = await tx
    .select({ name: subjects.name, p: examPapers })
    .from(examPapers)
    .innerJoin(subjects, eq(subjects.id, examPapers.subjectId))
    .where(and(eq(examPapers.examId, e.id), eq(examPapers.classId, fromClassId)));
  if (!from.length) throw Errors.validation("That class has no papers to copy yet.");
  const out: { classId: string; copied: number; missing: string[] }[] = [];
  for (const classId of toClassIds.filter((c) => c !== fromClassId && e.classIds.includes(c))) {
    const subs = await tx.select({ id: subjects.id, name: subjects.name }).from(subjects).where(and(eq(subjects.sessionId, e.sessionId), eq(subjects.classId, classId)));
    const byName = new Map(subs.map((s) => [s.name.toLowerCase(), s.id]));
    const rows: PaperInput[] = [];
    const missing: string[] = [];
    for (const f of from) {
      const id = byName.get(f.name.toLowerCase());
      if (!id) missing.push(f.name);
      else rows.push({ subjectId: id, date: f.p.date, startTime: f.p.startTime, endTime: f.p.endTime, maxMarks: f.p.maxMarks, passingMarks: f.p.passingMarks, syllabus: f.p.syllabus });
    }
    // subjects this class has but the source doesn't keep their existing rows
    const existing = await tx.select().from(examPapers).where(and(eq(examPapers.examId, e.id), eq(examPapers.classId, classId)));
    for (const p of existing)
      if (!rows.some((r) => r.subjectId === p.subjectId))
        rows.push({ subjectId: p.subjectId, date: p.date, startTime: p.startTime, endTime: p.endTime, maxMarks: p.maxMarks, passingMarks: p.passingMarks, syllabus: p.syllabus });
    await saveDateSheet(tx, actor, e.id, classId, rows);
    out.push({ classId, copied: rows.length, missing });
  }
  return out;
}

/** Each covered section gets its own copy of every paper (its marks sheet). */
async function syncAssessments(tx: Tx, schoolId: string, examId: string) {
  const e = await loadExam(tx, schoolId, examId);
  const papers = await tx
    .select({ p: examPapers, subject: subjects.name })
    .from(examPapers)
    .innerJoin(subjects, eq(subjects.id, examPapers.subjectId))
    .where(eq(examPapers.examId, e.id));
  const secs = await tx
    .select({ id: sections.id, classId: sections.classId })
    .from(sections)
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, e.sessionId), e.classIds.length ? inArray(sections.classId, e.classIds) : sql`false`));
  let sheets = 0;
  for (const { p, subject } of papers) {
    for (const s of secs.filter((x) => x.classId === p.classId)) {
      const values = { title: `${e.name} · ${subject}`, date: p.date, startTime: p.startTime, endTime: p.endTime, maxMarks: p.maxMarks, passingMarks: p.passingMarks, syllabus: p.syllabus };
      await tx
        .insert(assessments)
        .values({ schoolId, sessionId: e.sessionId, kind: "exam_paper", examId: e.id, paperId: p.id, sectionId: s.id, subjectId: p.subjectId, ...values })
        .onConflictDoUpdate({ target: [assessments.paperId, assessments.sectionId], set: values });
      sheets++;
    }
  }
  return { e, papers, secs, sheets };
}

/** Tell the calendar (and, on first publish, parents) what the date sheet now holds. */
async function resend(tx: Tx, schoolId: string, examId: string, opts: { notify: boolean; removed?: string[] }) {
  const { e, papers, secs } = await syncAssessments(tx, schoolId, examId);
  await emit(tx, schoolId, "DateSheetPublished", {
    examId: e.id,
    name: e.name,
    papers: papers.map(({ p, subject }) => ({
      paperId: p.id,
      title: `${e.name}: ${subject}`,
      date: p.date,
      startTime: p.startTime,
      endTime: p.endTime,
      sectionIds: secs.filter((s) => s.classId === p.classId).map((s) => s.id),
    })),
    removedPaperIds: opts.removed ?? [],
    notify: opts.notify,
  });
  return { papers: papers.length, sections: secs.length };
}

/**
 * Doc: "Publishing the date sheet adds the papers to the academic calendar and notifies
 * parents. Marks entry opens for teachers after each paper's date."
 */
export async function publishDateSheet(tx: Tx, actor: AcademicActor, examId: string) {
  const e = await loadExam(tx, actor.schoolId, examId);
  await ensureWritable(tx, actor, e.sessionId);
  if (e.status !== "draft") throw Errors.conflict("ALREADY_PUBLISHED", "The date sheet is already published. Changes you make now update the app and calendar straight away.");
  const counts = await tx.select({ classId: examPapers.classId, n: count() }).from(examPapers).where(eq(examPapers.examId, e.id)).groupBy(examPapers.classId);
  const have = new Set(counts.map((c) => c.classId));
  const empty = e.classIds.filter((c) => !have.has(c));
  if (empty.length) {
    const names = await tx.select({ name: classes.name }).from(classes).where(inArray(classes.id, empty)).orderBy(asc(classes.displayOrder));
    throw Errors.validation(`Add papers for ${names.map((n) => n.name).join(", ")} before publishing.`);
  }
  await tx.update(exams).set({ status: "scheduled", dateSheetPublishedAt: new Date() }).where(eq(exams.id, e.id));
  const res = await resend(tx, actor.schoolId, e.id, { notify: true });
  await record(tx, actor, "exams.datesheet_published", `Published the ${e.name} date sheet: ${res.papers} papers for ${res.sections} sections`, { entity: "exam", entityId: e.id });
  return res;
}

/** The exam with its classes and date sheet, for the editor. */
export async function examDetail(tx: Tx, schoolId: string, examId: string) {
  const e = await loadExam(tx, schoolId, examId);
  const [session] = await tx.select().from(academicSessions).where(eq(academicSessions.id, e.sessionId));
  const cls = await tx
    .select({ id: classes.id, name: classes.name, short: classes.shortName, order: classes.displayOrder })
    .from(classes)
    .where(and(eq(classes.schoolId, schoolId), e.classIds.length ? inArray(classes.id, e.classIds) : sql`false`))
    .orderBy(asc(classes.displayOrder));
  const subs = await tx
    .select({ id: subjects.id, classId: subjects.classId, name: subjects.name, color: subjects.color, order: subjects.displayOrder })
    .from(subjects)
    .where(and(eq(subjects.sessionId, e.sessionId), e.classIds.length ? inArray(subjects.classId, e.classIds) : sql`false`))
    .orderBy(asc(subjects.displayOrder), asc(subjects.name));
  const papers = await tx.select().from(examPapers).where(eq(examPapers.examId, e.id)).orderBy(asc(examPapers.date), asc(examPapers.startTime));
  const sectionCounts = await tx
    .select({ classId: sections.classId, n: count() })
    .from(sections)
    .where(and(eq(sections.sessionId, e.sessionId), e.classIds.length ? inArray(sections.classId, e.classIds) : sql`false`))
    .groupBy(sections.classId);
  return {
    exam: e,
    session: session!,
    classes: cls.map((c) => ({
      ...c,
      sections: sectionCounts.find((s) => s.classId === c.id)?.n ?? 0,
      subjects: subs.filter((s) => s.classId === c.id),
      papers: papers.filter((p) => p.classId === c.id),
    })),
    firstDate: papers[0]?.date ?? null,
    lastDate: papers.at(-1)?.date ?? null,
  };
}
export type ExamDetail = Awaited<ReturnType<typeof examDetail>>;
