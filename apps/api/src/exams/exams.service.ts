import { Inject, Injectable } from "@nestjs/common";
import {
  type ClassResults,
  type DateSheetBody,
  type ExamBody,
  type ExamClass,
  type ExamDetail,
  type ExamSummary,
  type GradeBand,
  type GradingScaleBody,
  type GradingScaleView,
  type MarkFlag,
  type MarkSheetView,
  type MyExam,
  type MyExams,
  type MySheets,
  type PaperView,
  SCALE_TEMPLATES,
  type SaveMarks,
  type Score,
  type SheetCounts,
  type SheetItem,
  type SheetStatus,
  type StudentResult,
  examTotal,
  fmtMarks,
  gradeFor,
  passedPaper,
  scorePercent,
  sectionLabel,
  sheetStats,
  todayIn,
  weightedPercent,
} from "@erp/contracts";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { shortDay } from "../attendance/attendance.service";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { NotifyService } from "../notify/notify.service";
import { myStudent } from "../timetable/family";
import { type Teaching, teachingOf } from "../syllabus/teaching";
import { familiesOf, listNames } from "./families";

type Body<T extends z.ZodType> = z.output<T>;
type ExamRow = { id: string; name: string; weight: number; sessionId: string; datesheetSentAt: Date | null };
type Pupil = { id: string; name: string; admissionNo: string; rollNo: number | null };

const emptyCounts = (): SheetCounts => ({ total: 0, open: 0, submitted: 0, checked: 0, published: 0 });
const count = (c: SheetCounts, s: SheetStatus) => {
  c.total++;
  c[s]++;
};
const byRoll = (a: Pupil, b: Pupil) => (a.rollNo ?? 1e9) - (b.rollNo ?? 1e9) || a.name.localeCompare(b.name);
const twoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

/**
 * Exams, the date sheet and marks (Module 9). "Set up exams and schedules"
 * makes exams and each class's papers; subject teachers enter their
 * sections' marks and submit them; the class teacher (or anyone who checks
 * every class) checks them or sends them back; "Publish results" releases a
 * class once every sheet is checked, and families are told. Marks changed
 * after that need "Change marks after publishing" and each change is audited.
 */
@Injectable()
export class ExamsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private async clock(tx: Tx, schoolId: string) {
    const session = await currentSession(tx, schoolId);
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
    return { session, today: todayIn(school.timezone) };
  }

  /* ------------------------------------------------------------ grading */

  private async bands(tx: Tx, schoolId: string): Promise<{ name: string; bands: GradeBand[]; custom: boolean }> {
    const row = await tx.gradingScale.findFirst({ where: { schoolId } });
    if (row) return { name: row.name, bands: row.bands as GradeBand[], custom: true };
    return { name: SCALE_TEMPLATES.cbse.name, bands: SCALE_TEMPLATES.cbse.bands.map((b) => ({ ...b })), custom: false };
  }

  scale(c: SchoolCtx): Promise<GradingScaleView> {
    return this.run(c, (tx) => this.bands(tx, c.who.schoolId));
  }

  saveScale(c: SchoolCtx, body: Body<typeof GradingScaleBody>): Promise<GradingScaleView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const before = await this.bands(tx, schoolId);
      await tx.gradingScale.upsert({
        where: { schoolId },
        create: { schoolId, name: body.name, bands: body.bands },
        update: { name: body.name, bands: body.bands },
      });
      await auditBy(tx, c, {
        action: "grading.update",
        entity: "grading_scale",
        subject: body.name,
        before: { name: before.name, grades: before.bands.map((b) => `${b.grade} ${b.min}%`).join(", ") },
        after: { name: body.name, grades: body.bands.map((b) => `${b.grade} ${b.min}%`).join(", ") },
      });
      return { name: body.name, bands: body.bands, custom: true };
    });
  }

  /* -------------------------------------------------------------- scope */

  /** The subjects a member teaches per section (subject teachers only: a class teacher doesn't enter other subjects' marks). */
  private async teaching(tx: Tx, c: SchoolCtx, sessionId: string): Promise<Teaching[]> {
    const enter = scopeOf(c.who, "marks.enter");
    const verify = scopeOf(c.who, "marks.verify");
    if (enter !== "assigned" && verify !== "assigned") return [];
    return teachingOf(tx, c.who.schoolId, sessionId, c.who.membershipId);
  }

  private canEnter(c: SchoolCtx, mine: Teaching[], sectionId: string, subjectId: string) {
    const scope = scopeOf(c.who, "marks.enter");
    if (scope === "all") return true;
    return scope === "assigned" && mine.some((t) => t.sectionId === sectionId && t.subjectId === subjectId);
  }

  private canVerify(c: SchoolCtx, mine: Teaching[], sectionId: string) {
    const scope = scopeOf(c.who, "marks.verify");
    if (scope === "all") return true;
    return scope === "assigned" && mine.some((t) => t.sectionId === sectionId && t.subjectId === null);
  }

  /** Anyone who sees every class's marks: the exam office and whoever publishes or checks them all. */
  private seesAll(c: SchoolCtx) {
    return can(c.who, "exams.manage") || can(c.who, "marks.publish") || scopeOf(c.who, "marks.verify") === "all" || scopeOf(c.who, "marks.enter") === "all";
  }

  /* ------------------------------------------------------------- shared */

  private async exam(tx: Tx, schoolId: string, id: string): Promise<ExamRow> {
    if (!UUID.test(id)) throw Errors.notFound("Exam");
    const e = await tx.exam.findFirst({ where: { id, schoolId }, select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true } });
    if (!e) throw Errors.notFound("Exam");
    return e;
  }

  /** The students on a section's sheet: this year's students of the section, and anyone already marked on it. */
  private async pupils(tx: Tx, schoolId: string, sessionId: string, sectionId: string, marked: string[] = []): Promise<Pupil[]> {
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

  /** How many students each section has this year. */
  private async strengths(tx: Tx, schoolId: string, sessionId: string, sectionIds: string[]) {
    const rows = await tx.enrolment.groupBy({
      by: ["sectionId"],
      where: { schoolId, sessionId, sectionId: { in: sectionIds }, status: { not: "left" }, student: { status: "active" } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.sectionId, r._count._all]));
  }

  /**
   * Every paper gets a sheet for each section of its class that has
   * students; run after the date sheet changes and before sheets are listed,
   * so a section added later still gets its sheets.
   */
  private async ensureSheets(tx: Tx, schoolId: string, where: { examId?: string; sessionId?: string }) {
    const papers = await tx.examPaper.findMany({
      where: { schoolId, ...(where.examId ? { examId: where.examId } : { exam: { sessionId: where.sessionId } }) },
      select: { id: true, class: { select: { sessionId: true, sections: { select: { id: true } } } } },
    });
    if (!papers.length) return;
    const sessionId = papers[0]!.class.sessionId;
    const strength = await this.strengths(
      tx,
      schoolId,
      sessionId,
      papers.flatMap((p) => p.class.sections.map((s) => s.id)),
    );
    const data = papers.flatMap((p) =>
      p.class.sections.filter((s) => (strength.get(s.id) ?? 0) > 0).map((s) => ({ schoolId, paperId: p.id, sectionId: s.id })),
    );
    if (data.length) await tx.markSheet.createMany({ data, skipDuplicates: true });
  }

  /** The subject teacher of each section and subject, from the assignments (then the timetable). */
  private async teachersOf(tx: Tx, schoolId: string, sectionIds: string[]) {
    const [assigned, slots] = await Promise.all([
      tx.teacherAssignment.findMany({
        where: { schoolId, sectionId: { in: sectionIds }, kind: "subject_teacher", subjectId: { not: null } },
        select: { sectionId: true, subjectId: true, membership: { select: { user: { select: { name: true } } } } },
      }),
      tx.timetableSlot.findMany({
        where: { schoolId, sectionId: { in: sectionIds }, subjectId: { not: null }, membershipId: { not: null } },
        select: { sectionId: true, subjectId: true, membership: { select: { user: { select: { name: true } } } } },
      }),
    ]);
    const out = new Map<string, string>();
    for (const r of [...slots, ...assigned]) if (r.membership) out.set(`${r.sectionId}:${r.subjectId}`, r.membership.user.name);
    return out;
  }

  private async classTeachers(tx: Tx, schoolId: string, sectionIds: string[]) {
    const rows = await tx.teacherAssignment.findMany({
      where: { schoolId, sectionId: { in: sectionIds }, kind: "class_teacher" },
      select: { sectionId: true, membership: { select: { user: { select: { name: true } } } } },
    });
    return new Map(rows.map((r) => [r.sectionId, r.membership.user.name]));
  }

  /* -------------------------------------------------------------- exams */

  private async summaries(tx: Tx, schoolId: string, exams: ExamRow[]): Promise<ExamSummary[]> {
    if (!exams.length) return [];
    const ids = exams.map((e) => e.id);
    const [papers, sheets, releases] = await Promise.all([
      tx.examPaper.findMany({ where: { schoolId, examId: { in: ids } }, select: { examId: true, classId: true, date: true, updatedAt: true } }),
      tx.markSheet.findMany({ where: { schoolId, paper: { examId: { in: ids } } }, select: { status: true, paper: { select: { examId: true } } } }),
      tx.examRelease.findMany({ where: { schoolId, examId: { in: ids } }, select: { examId: true } }),
    ]);
    return exams.map((e) => {
      const ps = papers.filter((p) => p.examId === e.id);
      const dates = ps.map((p) => isoDay(p.date)!).sort();
      const counts = emptyCounts();
      for (const s of sheets) if (s.paper.examId === e.id) count(counts, s.status);
      return {
        id: e.id,
        name: e.name,
        weight: e.weight,
        from: dates[0] ?? null,
        to: dates[dates.length - 1] ?? null,
        papers: ps.length,
        classes: new Set(ps.map((p) => p.classId)).size,
        released: releases.filter((r) => r.examId === e.id).length,
        counts,
        datesheetSentAt: e.datesheetSentAt?.toISOString() ?? null,
        datesheetChanged: Boolean(e.datesheetSentAt && ps.some((p) => p.updatedAt > e.datesheetSentAt!)),
      };
    });
  }

  list(c: SchoolCtx): Promise<ExamSummary[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      await this.ensureSheets(tx, schoolId, { sessionId: session.id });
      const exams = await tx.exam.findMany({
        where: { schoolId, sessionId: session.id },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true },
      });
      const out = await this.summaries(tx, schoolId, exams);
      // in date order; exams with no papers yet at the end, oldest first
      return out.sort((a, b) => (a.from ?? "9999").localeCompare(b.from ?? "9999"));
    });
  }

  create(c: SchoolCtx, body: Body<typeof ExamBody>): Promise<ExamSummary> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      if (await tx.exam.findFirst({ where: { schoolId, sessionId: session.id, name: { equals: body.name, mode: "insensitive" } }, select: { id: true } }))
        throw Errors.conflict("EXAM_EXISTS", `${session.name} already has an exam called "${body.name}".`);
      const e = await tx.exam.create({
        data: { schoolId, sessionId: session.id, name: body.name, weight: body.weight },
        select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true },
      });
      await auditBy(tx, c, { action: "exam.create", entity: "exam", entityId: e.id, subject: e.name, after: { name: e.name, weight: e.weight } });
      return (await this.summaries(tx, schoolId, [e]))[0]!;
    });
  }

  update(c: SchoolCtx, id: string, body: Body<typeof ExamBody>): Promise<ExamSummary> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, id);
      const clash = await tx.exam.findFirst({
        where: { schoolId, sessionId: e.sessionId, id: { not: e.id }, name: { equals: body.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (clash) throw Errors.conflict("EXAM_EXISTS", `There is already an exam called "${body.name}" this year.`);
      const after = await tx.exam.update({
        where: { id: e.id },
        data: { name: body.name, weight: body.weight },
        select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true },
      });
      const before: Record<string, unknown> = {};
      const changed: Record<string, unknown> = {};
      if (e.name !== after.name) [before.name, changed.name] = [e.name, after.name];
      if (e.weight !== after.weight) [before.weight, changed.weight] = [e.weight, after.weight];
      if (Object.keys(changed).length)
        await auditBy(tx, c, { action: "exam.update", entity: "exam", entityId: e.id, subject: after.name, before, after: changed });
      return (await this.summaries(tx, schoolId, [after]))[0]!;
    });
  }

  remove(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, id);
      const marks = await tx.mark.count({ where: { schoolId, sheet: { paper: { examId: e.id } } } });
      if (marks) throw Errors.conflict("EXAM_HAS_MARKS", `Marks have been entered for ${e.name}, so it can't be removed.`);
      await tx.exam.delete({ where: { id: e.id } });
      await auditBy(tx, c, { action: "exam.delete", entity: "exam", entityId: e.id, subject: e.name });
      return { ok: true as const };
    });
  }

  detail(c: SchoolCtx, id: string): Promise<ExamDetail> {
    return this.run(c, (tx) => this.detailTx(tx, c, id));
  }

  private async detailTx(tx: Tx, c: SchoolCtx, id: string): Promise<ExamDetail> {
    const schoolId = c.who.schoolId;
    const e = await this.exam(tx, schoolId, id);
    await this.ensureSheets(tx, schoolId, { examId: e.id });
    const summary = (await this.summaries(tx, schoolId, [e]))[0]!;
    const all = this.seesAll(c);
    const mine = all ? [] : await this.teaching(tx, c, e.sessionId);
    const mySections = new Set(mine.map((t) => t.sectionId));
    const classes = await tx.schoolClass.findMany({
      where: { schoolId, sessionId: e.sessionId },
      orderBy: { position: "asc" },
      select: {
        id: true,
        name: true,
        subjects: { where: { subject: { kind: "scholastic" } }, select: { subject: { select: { id: true, name: true } } } },
        sections: { orderBy: { name: "asc" }, select: { id: true, name: true } },
      },
    });
    const papers = await tx.examPaper.findMany({
      where: { schoolId, examId: e.id },
      orderBy: [{ date: "asc" }, { startsAt: "asc" }, { subject: { name: "asc" } }],
      include: { subject: { select: { id: true, name: true } }, sheets: { include: { _count: { select: { marks: true } } } } },
    });
    const releases = await tx.examRelease.findMany({ where: { schoolId, examId: e.id } });
    const sectionIds = classes.flatMap((k) => k.sections.map((s) => s.id));
    const [strength, teachers, classTeacher] = await Promise.all([
      this.strengths(tx, schoolId, e.sessionId, sectionIds),
      this.teachersOf(tx, schoolId, sectionIds),
      this.classTeachers(tx, schoolId, sectionIds),
    ]);
    const out: ExamClass[] = [];
    for (const k of classes) {
      const sections = k.sections.filter((s) => all || mySections.has(s.id));
      if (!sections.length) continue;
      const ps = papers.filter((p) => p.classId === k.id);
      const counts = emptyCounts();
      const r = releases.find((x) => x.classId === k.id);
      out.push({
        id: k.id,
        name: k.name,
        subjects: k.subjects.map((x) => x.subject).sort((a, b) => a.name.localeCompare(b.name)),
        papers: ps.map((p) => this.paperView(p, e.datesheetSentAt)),
        sections: sections.map((s) => {
          const sheets: ExamClass["sections"][number]["sheets"] = {};
          for (const p of ps) {
            const sh = p.sheets.find((x) => x.sectionId === s.id);
            if (!sh) continue;
            count(counts, sh.status);
            sheets[p.id] = {
              id: sh.id,
              status: sh.status,
              entered: sh._count.marks,
              strength: strength.get(s.id) ?? 0,
              teacher: teachers.get(`${s.id}:${p.subjectId}`) ?? null,
              returnNote: sh.returnNote,
            };
          }
          return { id: s.id, label: sectionLabel(k.name, s.name), classTeacher: classTeacher.get(s.id) ?? null, sheets };
        }),
        counts,
        released: r ? { at: r.publishedAt.toISOString(), by: r.publishedByName } : null,
      });
    }
    return { ...summary, classes: out, canManage: can(c.who, "exams.manage"), canPublish: can(c.who, "marks.publish") };
  }

  private paperView(
    p: {
      id: string;
      subject: { id: string; name: string };
      date: Date;
      startsAt: string | null;
      endsAt: string | null;
      maxMarks: number;
      passMarks: number | null;
      syllabus: string | null;
      updatedAt: Date;
    },
    sentAt: Date | null,
  ): PaperView {
    return {
      id: p.id,
      subject: p.subject,
      date: isoDay(p.date)!,
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      maxMarks: p.maxMarks,
      passMarks: p.passMarks,
      syllabus: p.syllabus,
      changed: Boolean(sentAt && p.updatedAt > sentAt),
    };
  }

  /** Save a class's whole date sheet. A paper left out is removed if no marks are in; a paper with marks keeps its maximum above the highest mark. */
  saveDateSheet(c: SchoolCtx, examId: string, classId: string, body: Body<typeof DateSheetBody>): Promise<ExamDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, examId);
      if (!UUID.test(classId)) throw Errors.notFound("Class");
      const k = await tx.schoolClass.findFirst({
        where: { id: classId, schoolId, sessionId: e.sessionId },
        select: {
          id: true,
          name: true,
          subjects: { where: { subject: { kind: "scholastic" } }, select: { subjectId: true, subject: { select: { name: true } } } },
        },
      });
      if (!k) throw Errors.notFound("Class");
      const session = await tx.academicSession.findUniqueOrThrow({ where: { id: e.sessionId }, select: { name: true, startsOn: true, endsOn: true } });
      const from = isoDay(session.startsOn)!;
      const to = isoDay(session.endsOn)!;
      body.papers.forEach((p, i) => {
        if (!k.subjects.some((s) => s.subjectId === p.subjectId))
          throw Errors.validation(`That subject isn't taught in ${k.name}.`, { fields: { [`papers.${i}.subjectId`]: "Not taught in this class." } });
        if (p.date < from || p.date > to)
          throw Errors.validation(`Papers must be within ${session.name}.`, { fields: { [`papers.${i}.date`]: `Choose a day in ${session.name}.` } });
      });
      const released = await tx.examRelease.findFirst({ where: { schoolId, examId: e.id, classId: k.id }, select: { id: true } });
      const existing = await tx.examPaper.findMany({
        where: { schoolId, examId: e.id, classId: k.id },
        include: { subject: { select: { name: true } }, sheets: { select: { marks: { select: { value: true } } } } },
      });
      const nameOf = (subjectId: string) => k.subjects.find((s) => s.subjectId === subjectId)?.subject.name ?? "";
      for (const old of existing) {
        const marks = old.sheets.flatMap((s) => s.marks);
        const next = body.papers.find((p) => p.subjectId === old.subjectId);
        if (!next && marks.length) throw Errors.conflict("PAPER_HAS_MARKS", `Marks are in for ${old.subject.name}, so its paper can't be removed.`);
        const top = Math.max(0, ...marks.map((m) => m.value ?? 0));
        if (next && next.maxMarks < top)
          throw Errors.validation(`A student has ${fmtMarks(top)} in ${old.subject.name}, so the paper can't be out of fewer marks.`, {
            fields: { [`papers.${body.papers.indexOf(next)}.maxMarks`]: `At least ${fmtMarks(top)}.` },
          });
        if (released && next && (next.maxMarks !== old.maxMarks || next.passMarks !== old.passMarks))
          throw Errors.conflict("RESULTS_OUT", `${k.name}'s results are out, so ${old.subject.name}'s marks can't change.`);
      }
      if (released && body.papers.some((p) => !existing.some((o) => o.subjectId === p.subjectId)))
        throw Errors.conflict("RESULTS_OUT", `${k.name}'s results are out, so no paper can be added.`);
      const gone = existing.filter((o) => !body.papers.some((p) => p.subjectId === o.subjectId));
      if (gone.length) await tx.examPaper.deleteMany({ where: { schoolId, id: { in: gone.map((g) => g.id) } } });
      let changes = gone.length;
      for (const p of body.papers) {
        const data = { date: dayDate(p.date)!, startsAt: p.startsAt, endsAt: p.endsAt, maxMarks: p.maxMarks, passMarks: p.passMarks, syllabus: p.syllabus };
        const old = existing.find((o) => o.subjectId === p.subjectId);
        if (!old) {
          await tx.examPaper.create({ data: { schoolId, examId: e.id, classId: k.id, subjectId: p.subjectId, ...data } });
          changes++;
        } else if (
          isoDay(old.date) !== p.date ||
          old.startsAt !== p.startsAt ||
          old.endsAt !== p.endsAt ||
          old.maxMarks !== p.maxMarks ||
          old.passMarks !== p.passMarks ||
          old.syllabus !== p.syllabus
        ) {
          await tx.examPaper.update({ where: { id: old.id }, data });
          changes++;
        }
      }
      if (changes) {
        await this.ensureSheets(tx, schoolId, { examId: e.id });
        await auditBy(tx, c, {
          action: "exam.datesheet",
          entity: "exam",
          entityId: e.id,
          subject: `${e.name} · ${k.name}`,
          before: { papers: existing.map((o) => `${o.subject.name} ${isoDay(o.date)}`).join(", ") || null },
          after: {
            papers:
              [...body.papers]
                .sort((a, b) => a.date.localeCompare(b.date))
                .map((p) => `${nameOf(p.subjectId)} ${p.date}`)
                .join(", ") || null,
          },
        });
      }
      return this.detailTx(tx, c, e.id);
    });
  }

  /** Send (or send again) the date sheet to the families of every class with papers. */
  sendDateSheet(c: SchoolCtx, examId: string): Promise<{ sent: number; classes: number }> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, examId);
      const papers = await tx.examPaper.findMany({
        where: { schoolId, examId: e.id },
        orderBy: [{ date: "asc" }, { startsAt: "asc" }, { subject: { name: "asc" } }],
        select: { classId: true, date: true, subject: { select: { name: true } }, class: { select: { sections: { select: { id: true } } } } },
      });
      if (!papers.length) throw Errors.validation(`${e.name} has no papers yet. Add each class's papers first.`);
      const again = Boolean(e.datesheetSentAt);
      const byClass = new Map<string, typeof papers>();
      for (const p of papers) byClass.set(p.classId, [...(byClass.get(p.classId) ?? []), p]);
      const items = [];
      for (const ps of byClass.values()) {
        const first = ps[0]!;
        const last = ps[ps.length - 1]!;
        const body = `Starts ${shortDay(isoDay(first.date)!)} with ${first.subject.name}; ${ps.length} paper${ps.length === 1 ? "" : "s"} till ${shortDay(isoDay(last.date)!)}.`;
        const people = await familiesOf(
          tx,
          schoolId,
          first.class.sections.map((s) => s.id),
        );
        for (const [userId, studentId] of people)
          items.push({
            userId,
            category: "exams",
            title: again ? `${e.name} date sheet changed` : `${e.name} date sheet`,
            body,
            data: { examId: e.id, studentId },
          });
      }
      const ids = await this.notify.inbox(tx, schoolId, items);
      await tx.exam.update({ where: { id: e.id }, data: { datesheetSentAt: new Date() } });
      await auditBy(tx, c, {
        action: "exam.datesheet_send",
        entity: "exam",
        entityId: e.id,
        subject: e.name,
        after: { classes: byClass.size, people: ids.length },
      });
      return { ids, sent: ids.length, classes: byClass.size };
    }).then(async (r) => {
      if (r.ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: r.ids, kind: "notice" });
      return { sent: r.sent, classes: r.classes };
    });
  }

  /* --------------------------------------------------------- mark sheets */

  private async loadSheet(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Mark sheet");
    const s = await tx.markSheet.findFirst({
      where: { id, schoolId },
      include: {
        paper: { include: { exam: { select: { id: true, name: true, sessionId: true } }, subject: { select: { id: true, name: true } } } },
        section: { select: { id: true, name: true, classId: true, class: { select: { name: true } } } },
        marks: { select: { studentId: true, value: true, flag: true } },
      },
    });
    if (!s) throw Errors.notFound("Mark sheet");
    return s;
  }
  private async sheetFor(tx: Tx, c: SchoolCtx, id: string) {
    const schoolId = c.who.schoolId;
    const s = await this.loadSheet(tx, schoolId, id);
    const mine = await this.teaching(tx, c, s.paper.exam.sessionId);
    const enter = this.canEnter(c, mine, s.sectionId, s.paper.subjectId);
    const verify = this.canVerify(c, mine, s.sectionId);
    if (!enter && !verify && !this.seesAll(c)) throw Errors.notFound("Mark sheet");
    return { s, enter, verify };
  }

  private async sheetView(tx: Tx, c: SchoolCtx, id: string): Promise<MarkSheetView> {
    const schoolId = c.who.schoolId;
    const { s, enter, verify } = await this.sheetFor(tx, c, id);
    const { today } = await this.clock(tx, schoolId);
    const pupils = await this.pupils(
      tx,
      schoolId,
      s.paper.exam.sessionId,
      s.sectionId,
      s.marks.map((m) => m.studentId),
    );
    const byStudent = new Map(s.marks.map((m) => [m.studentId, m]));
    const date = isoDay(s.paper.date)!;
    const teachers = await this.teachersOf(tx, schoolId, [s.sectionId]);
    const scores: Score[] = pupils.map((p) => {
      const m = byStudent.get(p.id);
      return { value: m?.value ?? null, flag: (m?.flag as MarkFlag | null) ?? null, max: s.paper.maxMarks, pass: s.paper.passMarks };
    });
    const editPublished = can(c.who, "marks.edit_published");
    const edit = (s.status === "open" && enter && date <= today) || (s.status === "published" && editPublished && (enter || this.seesAll(c)));
    const mineSubmitted = s.submittedBy === c.who.membershipId;
    let lockedBecause: string | null = null;
    if (!edit) {
      if (s.status === "published") lockedBecause = 'The results are out. Changing a mark now needs "Change marks after publishing".';
      else if (s.status === "checked") lockedBecause = `Checked by ${s.checkedByName ?? "someone"}. To change a mark, it needs to be sent back first.`;
      else if (s.status === "submitted")
        lockedBecause = verify && !mineSubmitted ? null : "Submitted for checking. If it is sent back, the marks can be changed again.";
      else if (enter && date > today) lockedBecause = `Marks can be entered from ${shortDay(date)}, the day of the paper.`;
      else if (!enter) lockedBecause = `Only ${s.paper.subject.name}'s teacher for ${sectionLabel(s.section.class.name, s.section.name)} enters these marks.`;
    }
    return {
      id: s.id,
      exam: { id: s.paper.exam.id, name: s.paper.exam.name },
      paper: { id: s.paper.id, date, maxMarks: s.paper.maxMarks, passMarks: s.paper.passMarks, syllabus: s.paper.syllabus },
      subject: s.paper.subject,
      section: { id: s.sectionId, label: sectionLabel(s.section.class.name, s.section.name) },
      status: s.status,
      teacher: teachers.get(`${s.sectionId}:${s.paper.subjectId}`) ?? null,
      submitted: s.submittedAt ? { by: s.submittedByName, at: s.submittedAt.toISOString() } : null,
      checked: s.checkedAt ? { by: s.checkedByName, at: s.checkedAt.toISOString() } : null,
      returnNote: s.returnNote,
      publishedAt: s.publishedAt?.toISOString() ?? null,
      rows: pupils.map((p, i) => ({
        student: { id: p.id, name: p.name, admissionNo: p.admissionNo, rollNo: p.rollNo },
        value: scores[i]!.value,
        flag: scores[i]!.flag,
      })),
      stats: { ...sheetStats(scores), strength: pupils.length },
      can: {
        edit,
        submit: s.status === "open" && enter && date <= today,
        check: s.status === "submitted" && verify && !mineSubmitted,
        reopen: (s.status === "submitted" || s.status === "checked") && verify,
      },
      lockedBecause,
    };
  }

  sheet(c: SchoolCtx, id: string): Promise<MarkSheetView> {
    return this.run(c, (tx) => this.sheetView(tx, c, id));
  }

  /** Save marks (and submit them for checking, when asked). After results are out, each change is audited. */
  saveMarks(c: SchoolCtx, id: string, body: Body<typeof SaveMarks>): Promise<MarkSheetView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const view = await this.sheetView(tx, c, id);
      if (!view.can.edit) throw Errors.conflict("SHEET_LOCKED", view.lockedBecause ?? "These marks can't be changed.");
      const max = view.paper.maxMarks;
      const rows = new Map(view.rows.map((r) => [r.student.id, r]));
      const fields: Record<string, string> = {};
      for (const [i, m] of body.marks.entries()) {
        const r = rows.get(m.studentId);
        if (!r) throw Errors.validation("A student on the list isn't in this section.", { fields: { [`marks.${i}.studentId`]: "Not in this section." } });
        if (m.value != null && m.flag) fields[`marks.${i}.value`] = "Enter marks or AB/EX, not both.";
        else if (m.value != null && m.value > max)
          fields[`marks.${i}.value`] = `${r.student.name}'s ${fmtMarks(m.value)} is more than the paper's ${fmtMarks(max)}.`;
        else if (m.value != null && !twoDecimals(m.value)) fields[`marks.${i}.value`] = "Use at most two decimal places.";
      }
      const problems = Object.entries(fields);
      if (problems.length) throw Errors.validation(problems[0]![1], { fields });

      const published = view.status === "published";
      if (
        published &&
        body.marks.some((m) => m.value == null && m.flag == null && (rows.get(m.studentId)!.value != null || rows.get(m.studentId)!.flag != null))
      )
        throw Errors.validation("After the results are out, a mark can be changed but not cleared. Use AB or EX.");
      const changes: { name: string; before: string; after: string }[] = [];
      for (const m of body.marks) {
        const r = rows.get(m.studentId)!;
        const same = (r.value ?? null) === (m.value ?? null) && (r.flag ?? null) === (m.flag ?? null);
        if (same) continue;
        const show = (v: number | null, f: MarkFlag | null) => (f === "absent" ? "AB" : f === "exempt" ? "EX" : v == null ? "–" : fmtMarks(v));
        changes.push({ name: r.student.name, before: show(r.value, r.flag), after: show(m.value, m.flag) });
        if (m.value == null && m.flag == null) await tx.mark.deleteMany({ where: { schoolId, sheetId: view.id, studentId: m.studentId } });
        else
          await tx.mark.upsert({
            where: { schoolId_sheetId_studentId: { schoolId, sheetId: view.id, studentId: m.studentId } },
            create: { schoolId, sheetId: view.id, studentId: m.studentId, value: m.value, flag: m.flag, enteredBy: c.who.membershipId },
            update: { value: m.value, flag: m.flag, enteredBy: c.who.membershipId },
          });
      }
      if (published && changes.length) {
        for (const ch of changes)
          await auditBy(tx, c, {
            action: "marks.change",
            entity: "mark_sheet",
            entityId: view.id,
            subject: `${view.exam.name} · ${view.section.label} ${view.subject.name} · ${ch.name}`,
            before: { mark: ch.before },
            after: { mark: ch.after },
          });
      }
      if (body.submit && !published) {
        const marked = new Set((await tx.mark.findMany({ where: { schoolId, sheetId: view.id }, select: { studentId: true } })).map((m) => m.studentId));
        const missing = view.rows.filter((r) => !marked.has(r.student.id)).map((r) => r.student.name);
        if (missing.length)
          throw Errors.validation(
            `${missing.length === 1 ? "1 student has" : `${missing.length} students have`} no mark yet: ${listNames(missing)}. Enter marks, or AB (absent) or EX (exempt).`,
          );
        const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
        await tx.markSheet.update({
          where: { id: view.id },
          data: { status: "submitted", submittedBy: c.who.membershipId, submittedByName: me.user.name, submittedAt: new Date(), returnNote: null },
        });
      }
      return this.sheetView(tx, c, id);
    });
  }

  /** Check a submitted sheet: someone other than the person who submitted it. */
  check(c: SchoolCtx, id: string): Promise<MarkSheetView> {
    return this.run(c, async (tx) => {
      const view = await this.sheetView(tx, c, id);
      if (view.status !== "submitted") throw Errors.conflict("SHEET_NOT_SUBMITTED", "Only submitted marks can be checked.");
      if (!view.can.check) {
        const s = await tx.markSheet.findFirstOrThrow({ where: { id: view.id }, select: { submittedBy: true } });
        if (s.submittedBy === c.who.membershipId)
          throw Errors.conflict("OWN_SHEET", "You submitted these marks, so someone else checks them: the class teacher or the principal.");
        throw Errors.forbidden("check these marks");
      }
      const me = await tx.membership.findFirstOrThrow({
        where: { id: c.who.membershipId, schoolId: c.who.schoolId },
        select: { user: { select: { name: true } } },
      });
      await tx.markSheet.update({
        where: { id: view.id },
        data: { status: "checked", checkedBy: c.who.membershipId, checkedByName: me.user.name, checkedAt: new Date() },
      });
      return this.sheetView(tx, c, id);
    });
  }

  /** Send a submitted or checked sheet back to its teacher with a note (they are told in the app). */
  sendBack(c: SchoolCtx, id: string, note: string): Promise<MarkSheetView> {
    return this.run(c, async (tx) => {
      let ids: string[] = [];
      const schoolId = c.who.schoolId;
      const view = await this.sheetView(tx, c, id);
      if (!view.can.reopen)
        throw view.status === "open" || view.status === "published"
          ? Errors.conflict("SHEET_NOT_SUBMITTED", "Only submitted or checked marks can be sent back.")
          : Errors.forbidden("send these marks back");
      const s = await tx.markSheet.findFirstOrThrow({ where: { id: view.id }, select: { submittedBy: true } });
      await tx.markSheet.update({ where: { id: view.id }, data: { status: "open", returnNote: note, checkedBy: null, checkedByName: null, checkedAt: null } });
      await auditBy(tx, c, {
        action: "marks.return",
        entity: "mark_sheet",
        entityId: view.id,
        subject: `${view.exam.name} · ${view.section.label} ${view.subject.name}`,
        after: { note },
      });
      const to = s.submittedBy ? await tx.membership.findFirst({ where: { id: s.submittedBy, schoolId, status: "active" }, select: { userId: true } }) : null;
      if (to && s.submittedBy !== c.who.membershipId) {
        ids = await this.notify.inbox(tx, schoolId, [
          { userId: to.userId, category: "exams", title: `${view.section.label} ${view.subject.name} marks sent back`, body: note, data: { sheetId: view.id } },
        ]);
      }
      return { view: await this.sheetView(tx, c, id), ids };
    }).then(async ({ view, ids }) => {
      if (ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: ids, kind: "notice" });
      return view;
    });
  }

  /** A teacher's sheets this year. */
  mine(c: SchoolCtx): Promise<MySheets> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, today } = await this.clock(tx, schoolId);
      await this.ensureSheets(tx, schoolId, { sessionId: session.id });
      const mine = await this.teaching(tx, c, session.id);
      const enterAll = scopeOf(c.who, "marks.enter") === "all";
      const verifyAll = scopeOf(c.who, "marks.verify") === "all";
      const sections = [...new Set(mine.map((t) => t.sectionId))];
      const sheets = await tx.markSheet.findMany({
        where: { schoolId, paper: { exam: { sessionId: session.id } }, ...(enterAll || verifyAll ? {} : { sectionId: { in: sections } }) },
        include: {
          paper: {
            select: { date: true, maxMarks: true, subjectId: true, subject: { select: { id: true, name: true } }, exam: { select: { id: true, name: true } } },
          },
          section: { select: { id: true, name: true, class: { select: { name: true, position: true } } } },
          _count: { select: { marks: true } },
        },
      });
      const strength = await this.strengths(tx, schoolId, session.id, [...new Set(sheets.map((s) => s.sectionId))]);
      const item = (s: (typeof sheets)[number]): SheetItem => ({
        id: s.id,
        exam: s.paper.exam,
        subject: s.paper.subject,
        section: { id: s.section.id, label: sectionLabel(s.section.class.name, s.section.name) },
        date: isoDay(s.paper.date)!,
        maxMarks: s.paper.maxMarks,
        status: s.status,
        entered: s._count.marks,
        strength: strength.get(s.sectionId) ?? 0,
        returnNote: s.returnNote,
      });
      const byDate = (a: SheetItem, b: SheetItem) => a.date.localeCompare(b.date) || a.section.label.localeCompare(b.section.label);
      const entering = sheets.filter((s) => this.canEnter(c, mine, s.sectionId, s.paper.subjectId));
      return {
        today,
        toEnter: entering
          .filter((s) => s.status === "open" && isoDay(s.paper.date)! <= today)
          .map(item)
          .sort(byDate),
        toCheck: sheets
          .filter((s) => s.status === "submitted" && this.canVerify(c, mine, s.sectionId) && s.submittedBy !== c.who.membershipId)
          .map(item)
          .sort(byDate),
        upcoming: entering
          .filter((s) => s.status === "open" && isoDay(s.paper.date)! > today)
          .map(item)
          .sort(byDate),
        done: entering
          .filter((s) => s.status !== "open")
          .map(item)
          .sort((a, b) => byDate(b, a))
          .slice(0, 40),
      };
    });
  }

  /* ------------------------------------------------------------ results */

  /** Every student's marks in a class for an exam, with totals and grades. */
  private async classResults(tx: Tx, schoolId: string, e: ExamRow, classId: string, sectionIds?: string[]): Promise<ClassResults> {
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
    const { bands, name: scaleName } = await this.bands(tx, schoolId);
    const release = await tx.examRelease.findFirst({ where: { schoolId, examId: e.id, classId: k.id } });
    const students: StudentResult[] = [];
    const waiting: ClassResults["waiting"] = [];
    for (const sec of sections) {
      const marked = papers.flatMap((p) => p.sheets.filter((s) => s.sectionId === sec.id).flatMap((s) => s.marks.map((m) => m.studentId)));
      const pupils = await this.pupils(tx, schoolId, e.sessionId, sec.id, [...new Set(marked)]);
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

  results(c: SchoolCtx, examId: string, classId: string): Promise<ClassResults> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, examId);
      if (!UUID.test(classId)) throw Errors.notFound("Class");
      await this.ensureSheets(tx, schoolId, { examId: e.id });
      let sectionIds: string[] | undefined;
      if (!this.seesAll(c)) {
        const mine = await this.teaching(tx, c, e.sessionId);
        sectionIds = [...new Set(mine.filter((t) => t.subjectId === null).map((t) => t.sectionId))];
        if (!sectionIds.length) throw Errors.notFound("Class");
      }
      const r = await this.classResults(tx, schoolId, e, classId, sectionIds);
      if (sectionIds && !r.students.length && !r.papers.length) throw Errors.notFound("Class");
      return r;
    });
  }

  /** Release a class's results to families once every sheet is checked. */
  publish(c: SchoolCtx, examId: string, classId: string): Promise<ClassResults> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const e = await this.exam(tx, schoolId, examId);
      if (!UUID.test(classId)) throw Errors.notFound("Class");
      await this.ensureSheets(tx, schoolId, { examId: e.id });
      const before = await this.classResults(tx, schoolId, e, classId);
      if (before.released) throw Errors.conflict("RESULTS_OUT", `${before.class.name}'s ${e.name} results are already out.`);
      if (!before.papers.length) throw Errors.validation(`${before.class.name} has no papers in ${e.name}.`);
      if (before.waiting.length) {
        const n = before.waiting.length;
        const list = before.waiting.slice(0, 3).map((w) => `${w.section} ${w.subject}`);
        throw Errors.conflict(
          "SHEETS_NOT_CHECKED",
          `${n === 1 ? "1 mark sheet isn't" : `${n} mark sheets aren't`} checked yet: ${listNames(list, n)}. Results go out when every sheet is checked.`,
        );
      }
      const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
      const now = new Date();
      await tx.markSheet.updateMany({ where: { schoolId, paper: { examId: e.id, classId } }, data: { status: "published", publishedAt: now } });
      await tx.examRelease.create({
        data: { schoolId, examId: e.id, classId, publishedBy: c.who.membershipId, publishedByName: me.user.name, publishedAt: now },
      });
      const k = await tx.schoolClass.findFirstOrThrow({ where: { id: classId, schoolId }, select: { sections: { select: { id: true } } } });
      const people = await familiesOf(
        tx,
        schoolId,
        k.sections.map((s) => s.id),
      );
      const first = new Map(before.students.map((s) => [s.student.id, s.student.name.split(" ")[0]]));
      const ids = await this.notify.inbox(
        tx,
        schoolId,
        [...people].map(([userId, studentId]) => ({
          userId,
          category: "exams",
          title: `${e.name} results are out`,
          body: `${first.get(studentId) ?? "Your child"}'s marks are in the app.`,
          data: { examId: e.id, studentId },
        })),
      );
      await auditBy(tx, c, {
        action: "results.publish",
        entity: "exam",
        entityId: e.id,
        subject: `${e.name} · ${before.class.name}`,
        after: { students: before.students.length, papers: before.papers.length },
      });
      return { results: await this.classResults(tx, schoolId, e, classId), ids };
    }).then(async ({ results, ids }) => {
      if (ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: ids, kind: "notice" });
      return results;
    });
  }

  /* ------------------------------------------------------------ families */

  myExams(c: SchoolCtx, studentId?: string): Promise<MyExams> {
    if (!c.who.modules.includes("exams")) throw Errors.moduleOff("Exams and marks");
    // staff have no child here: "not found" whatever id they send
    if (c.who.audience === "staff") throw Errors.notFound("Student");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, today } = await this.clock(tx, schoolId);
      const child = await myStudent(tx, c, session.id, studentId);
      const out: MyExams = { student: { id: child.id, name: child.name, section: child.section?.label ?? null }, today, exams: [], year: null };
      if (!child.section) return out;
      const exams = await tx.exam.findMany({
        where: { schoolId, sessionId: session.id, papers: { some: { classId: child.section.classId } } },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true },
      });
      const { bands } = await this.bands(tx, schoolId);
      const cards = await tx.reportCard.findMany({
        where: { schoolId, studentId: child.id, examId: { in: exams.map((e) => e.id) } },
        select: { id: true, examId: true, status: true },
      });
      for (const e of exams) {
        const papers = await tx.examPaper.findMany({
          where: { schoolId, examId: e.id, classId: child.section.classId },
          orderBy: [{ date: "asc" }, { startsAt: "asc" }, { subject: { name: "asc" } }],
          include: { subject: { select: { name: true } } },
        });
        const release = await tx.examRelease.findFirst({ where: { schoolId, examId: e.id, classId: child.section.classId } });
        let result: MyExam["result"] = null;
        if (release) {
          const r = await this.classResults(tx, schoolId, e, child.section.classId);
          const me = r.students.find((s) => s.student.id === child.id);
          if (me) {
            const overall = gradeFor(bands, me.percent);
            result = {
              subjects: me.subjects.map((s, i) => ({ ...s, classAverage: r.papers[i]!.average, highest: r.papers[i]!.highest })),
              total: me.total,
              max: me.max,
              percent: me.percent,
              grade: overall?.grade ?? null,
              remark: overall?.remark ?? null,
              passed: me.passed,
              publishedAt: release.publishedAt.toISOString(),
            };
          }
        }
        const card = cards.find((x) => x.examId === e.id);
        out.exams.push({
          id: e.id,
          name: e.name,
          weight: e.weight,
          datesheet: e.datesheetSentAt
            ? papers.map((p) => ({
                subject: p.subject.name,
                date: isoDay(p.date)!,
                startsAt: p.startsAt,
                endsAt: p.endsAt,
                maxMarks: p.maxMarks,
                syllabus: p.syllabus,
              }))
            : [],
          result,
          reportCard: result && card ? { id: card.id, status: card.status as "queued" | "ready" | "failed" } : null,
        });
      }
      // newest first: the exam coming up or just out at the top
      out.exams.sort((a, b) => (b.datesheet[0]?.date ?? "").localeCompare(a.datesheet[0]?.date ?? ""));
      const weighted = out.exams.filter((x) => x.weight > 0 && x.result?.percent != null);
      const pct = weightedPercent(weighted.map((x) => ({ weight: x.weight, percent: x.result!.percent })));
      if (pct != null && weighted.length > 1)
        out.year = {
          percent: pct,
          grade: gradeFor(bands, pct)?.grade ?? null,
          exams: weighted.map((x) => ({ name: x.name, weight: x.weight, percent: x.result!.percent! })),
        };
      return out;
    });
  }
}
