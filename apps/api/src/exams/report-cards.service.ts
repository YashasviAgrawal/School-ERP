import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { type CardStatus, type FileLink, type ReportCardList, attendancePercent, gradeFor, sectionLabel, todayIn, weightedPercent } from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { newKey } from "../files/keys";
import { letterheadOf } from "../files/pdf-kit";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { RecordAccessService } from "../privacy/access-log.service";
import { teachingOf } from "../syllabus/teaching";
import { myStudent } from "../timetable/family";
import { type ReportCardData, reportCardPdf } from "./report-card-pdf";
import { type ExamRow, classResultsOf, gradingOf } from "./results";

export const REPORT_CARDS_JOB = "report-cards";
type CardsJob = { schoolId: string; examId: string; classId: string; cardIds: string[] };

const notReady = (status: string, error: string | null) =>
  status === "failed"
    ? new AppError(
        "REPORT_CARD_FAILED",
        error
          ? `The report card couldn't be made (${error}). Ask the school to make it again.`
          : "The report card couldn't be made. Ask the school to make it again.",
        409,
      )
    : new AppError("REPORT_CARD_NOT_READY", "The report card is being made. It will be ready in a moment.", 409);

/**
 * Report cards (Module 9, an add-on). When a class's results go out, each
 * student gets a card, made as a PDF by the worker and kept in the school's
 * files; a mark changed after that makes the class's cards again (the class
 * average and highest are on every card). Families download their child's;
 * the class teacher sees their section's; the exam office sees them all.
 */
@Injectable()
export class ReportCardsService implements OnModuleInit {
  private readonly log = new Logger("ReportCards");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
    private readonly access: RecordAccessService,
  ) {}

  onModuleInit() {
    processor("pdf", REPORT_CARDS_JOB, (job) => {
      const d = job.data as CardsJob;
      return this.render(d.schoolId, d.examId, d.classId, d.cardIds);
    });
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /* ------------------------------------------------------------- making */

  /**
   * Mark a class's cards to be made (every student with results, or only
   * those named), inside the caller's transaction. Returns the job to queue
   * once it commits, or null when the plan has no report cards.
   */
  async prepare(tx: Tx, c: SchoolCtx, e: ExamRow, classId: string, studentIds?: string[]): Promise<CardsJob | null> {
    if (!c.who.modules.includes("report_cards")) return null;
    const schoolId = c.who.schoolId;
    const r = await classResultsOf(tx, schoolId, e, classId);
    const sections = await tx.section.findMany({ where: { schoolId, classId }, select: { id: true, name: true } });
    const sectionOf = new Map(sections.map((s) => [sectionLabel(r.class.name, s.name), s.id]));
    const ids: string[] = [];
    for (const s of r.students) {
      if (studentIds && !studentIds.includes(s.student.id)) continue;
      const sectionId = sectionOf.get(s.student.section);
      if (!sectionId) continue;
      const card = await tx.reportCard.upsert({
        where: { schoolId_examId_studentId: { schoolId, examId: e.id, studentId: s.student.id } },
        create: { schoolId, examId: e.id, studentId: s.student.id, sectionId, status: "queued" },
        update: { sectionId, status: "queued", error: null },
        select: { id: true },
      });
      ids.push(card.id);
    }
    return ids.length ? { schoolId, examId: e.id, classId, cardIds: ids } : null;
  }

  /** Hand the cards to the worker. */
  async queue(job: CardsJob | null) {
    if (!job) return;
    await this.jobs.add("pdf", REPORT_CARDS_JOB, job, { jobId: `report-cards-${job.examId}-${job.classId}-${Date.now()}` });
  }

  /* -------------------------------------------------------------- staff */

  private async exam(tx: Tx, schoolId: string, id: string): Promise<ExamRow> {
    if (!UUID.test(id)) throw Errors.notFound("Exam");
    const e = await tx.exam.findFirst({ where: { id, schoolId }, select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true } });
    if (!e) throw Errors.notFound("Exam");
    return e;
  }

  /** The sections whose cards a member sees: every one, or those they're class teacher of. */
  private async visibleSections(tx: Tx, c: SchoolCtx, sessionId: string): Promise<string[] | null> {
    if (can(c.who, "reportcards.publish") || scopeOf(c.who, "reportcards.view") === "all") return null;
    if (scopeOf(c.who, "reportcards.view") !== "assigned") return [];
    const mine = await teachingOf(tx, c.who.schoolId, sessionId, c.who.membershipId);
    return [...new Set(mine.filter((t) => t.subjectId === null).map((t) => t.sectionId))];
  }

  private async listTx(tx: Tx, c: SchoolCtx, e: ExamRow, classId: string): Promise<ReportCardList> {
    const schoolId = c.who.schoolId;
    if (!UUID.test(classId)) throw Errors.notFound("Class");
    const k = await tx.schoolClass.findFirst({ where: { id: classId, schoolId, sessionId: e.sessionId }, select: { id: true, name: true } });
    if (!k) throw Errors.notFound("Class");
    const visible = await this.visibleSections(tx, c, e.sessionId);
    if (visible && !visible.length) throw Errors.notFound("Class");
    const sections = await tx.section.findMany({ where: { schoolId, classId, ...(visible ? { id: { in: visible } } : {}) }, select: { id: true } });
    if (visible && !sections.length) throw Errors.notFound("Class");
    const release = await tx.examRelease.findFirst({ where: { schoolId, examId: e.id, classId }, select: { id: true } });
    const rows = await tx.reportCard.findMany({
      where: { schoolId, examId: e.id, sectionId: { in: sections.map((s) => s.id) } },
      select: {
        id: true,
        status: true,
        error: true,
        madeAt: true,
        studentId: true,
        student: { select: { name: true, admissionNo: true, enrolments: { where: { sessionId: e.sessionId }, select: { rollNo: true } } } },
        section: { select: { name: true } },
      },
    });
    const cards = rows
      .map((r) => ({
        id: r.id,
        student: {
          id: r.studentId,
          name: r.student.name,
          admissionNo: r.student.admissionNo,
          rollNo: r.student.enrolments[0]?.rollNo ?? null,
          section: sectionLabel(k.name, r.section.name),
        },
        status: r.status as CardStatus,
        error: r.error,
        madeAt: r.madeAt?.toISOString() ?? null,
      }))
      .sort(
        (a, b) =>
          a.student.section.localeCompare(b.student.section) ||
          (a.student.rollNo ?? 1e9) - (b.student.rollNo ?? 1e9) ||
          a.student.name.localeCompare(b.student.name),
      );
    const counts = { total: cards.length, ready: 0, queued: 0, failed: 0 };
    for (const card of cards) counts[card.status]++;
    return {
      exam: { id: e.id, name: e.name },
      class: { id: k.id, name: k.name },
      enabled: c.who.modules.includes("report_cards"),
      released: Boolean(release),
      canRemake: can(c.who, "reportcards.publish") && Boolean(release),
      counts,
      cards,
    };
  }

  list(c: SchoolCtx, examId: string, classId: string): Promise<ReportCardList> {
    return this.run(c, async (tx) => this.listTx(tx, c, await this.exam(tx, c.who.schoolId, examId), classId));
  }

  /** Make a class's cards again: after the school's letterhead or grading changed, or when some failed. */
  remake(c: SchoolCtx, examId: string, classId: string): Promise<ReportCardList> {
    return this.run(c, async (tx) => {
      const e = await this.exam(tx, c.who.schoolId, examId);
      if (!UUID.test(classId)) throw Errors.notFound("Class");
      const release = await tx.examRelease.findFirst({ where: { schoolId: c.who.schoolId, examId: e.id, classId }, select: { id: true } });
      if (!release) throw Errors.conflict("RESULTS_NOT_OUT", "Report cards are made when the class's results go out. Publish the results first.");
      const job = await this.prepare(tx, c, e, classId);
      return { list: await this.listTx(tx, c, e, classId), job };
    }).then(async ({ list, job }) => {
      await this.queue(job);
      return list;
    });
  }

  private async link(card: { status: string; error: string | null; file: { key: string; name: string | null } | null }): Promise<FileLink> {
    if (card.status !== "ready" || !card.file) throw notReady(card.status, card.error);
    const seconds = 5 * 60;
    const url = await this.store.signDownload(card.file.key, { fileName: card.file.name ?? "Report card.pdf", inline: true, expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  private async card(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Report card");
    const r = await tx.reportCard.findFirst({
      where: { id, schoolId },
      select: {
        id: true,
        status: true,
        error: true,
        studentId: true,
        sectionId: true,
        examId: true,
        exam: { select: { sessionId: true } },
        section: { select: { classId: true } },
        file: { select: { key: true, name: true, deletedAt: true } },
      },
    });
    if (!r) throw Errors.notFound("Report card");
    return { ...r, file: r.file && !r.file.deletedAt ? r.file : null };
  }

  /** A five-minute link to a card's PDF, for staff who may see it. */
  async staffLink(c: SchoolCtx, id: string): Promise<FileLink> {
    const r = await this.run(c, async (tx) => {
      const r = await this.card(tx, c.who.schoolId, id);
      const visible = await this.visibleSections(tx, c, r.exam.sessionId);
      if (visible && !visible.includes(r.sectionId)) throw Errors.notFound("Report card");
      await this.access.record(c, r.studentId, "report_card", tx);
      return r;
    });
    return this.link(r);
  }

  /** A five-minute link to a child's card, for their family once the results are out. */
  async familyLink(c: SchoolCtx, id: string): Promise<FileLink> {
    if (!c.who.modules.includes("report_cards")) throw Errors.moduleOff("Report cards");
    if (c.who.audience === "staff") throw Errors.notFound("Report card");
    const r = await this.run(c, async (tx) => {
      const r = await this.card(tx, c.who.schoolId, id);
      const session = await currentSession(tx, c.who.schoolId);
      try {
        await myStudent(tx, c, session.id, r.studentId, { leavers: true });
      } catch {
        throw Errors.notFound("Report card");
      }
      const release = await tx.examRelease.findFirst({
        where: { schoolId: c.who.schoolId, examId: r.examId, classId: r.section.classId },
        select: { id: true },
      });
      if (!release) throw Errors.notFound("Report card");
      return r;
    });
    return this.link(r);
  }

  /* ------------------------------------------------------------- worker */

  /** Everything a class's cards share, loaded once per job. */
  private async shared(tx: Tx, schoolId: string, examId: string, classId: string) {
    const e = await tx.exam.findFirst({
      where: { id: examId, schoolId },
      select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true, session: { select: { name: true, startsOn: true } } },
    });
    if (!e) return null;
    const results = await classResultsOf(tx, schoolId, e, classId);
    const grading = await gradingOf(tx, schoolId);
    const release = await tx.examRelease.findFirst({ where: { schoolId, examId, classId }, select: { publishedAt: true } });
    const lastPaper = await tx.examPaper.findFirst({ where: { schoolId, examId, classId }, orderBy: { date: "desc" }, select: { date: true } });
    const school = await tx.school.findUniqueOrThrow({
      where: { id: schoolId },
      select: { name: true, board: true, address: true, contact: true, brand: true, timezone: true },
    });
    const today = todayIn(school.timezone);
    // the other weighted exams of the year whose results are out for the class
    const others = await tx.exam.findMany({
      where: { schoolId, sessionId: e.sessionId, weight: { gt: 0 }, releases: { some: { classId } } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, weight: true, sessionId: true, datesheetSentAt: true },
    });
    const year = [];
    for (const x of others) year.push({ exam: x, results: x.id === e.id ? results : await classResultsOf(tx, schoolId, x, classId) });
    const sections = await tx.section.findMany({
      where: { schoolId, classId },
      select: { id: true, assignments: { where: { kind: "class_teacher" }, select: { membership: { select: { user: { select: { name: true } } } } } } },
    });
    const until = lastPaper ? isoDay(lastPaper.date)! : today;
    return {
      e,
      results,
      grading,
      // the day in the school's own time: a class released just after midnight is that day's
      released: release ? todayIn(school.timezone, release.publishedAt) : null,
      school,
      today,
      until: until < today ? until : today,
      year,
      classTeacher: new Map(sections.map((s) => [s.id, s.assignments[0]?.membership.user.name ?? null])),
    };
  }

  private async data(tx: Tx, schoolId: string, ctx: NonNullable<Awaited<ReturnType<ReportCardsService["shared"]>>>, studentId: string, sectionId: string) {
    const me = ctx.results.students.find((s) => s.student.id === studentId);
    if (!me) return null;
    const student = await tx.student.findFirstOrThrow({
      where: { id: studentId, schoolId },
      select: {
        dateOfBirth: true,
        guardians: { orderBy: [{ primary: "desc" }, { createdAt: "asc" }], select: { relation: true, user: { select: { name: true } } } },
      },
    });
    const who = (rel: string) => student.guardians.find((g) => g.relation === rel)?.user.name ?? null;
    const records = await tx.attendanceRecord.findMany({
      where: { schoolId, studentId, date: { gte: ctx.e.session.startsOn, lte: dayDate(ctx.until)! } },
      select: { status: true },
    });
    const n = (s: string) => records.filter((r) => r.status === s).length;
    const counted = { present: n("present"), late: n("late"), absent: n("absent") };
    const days = counted.present + counted.late + counted.absent;
    const grade = gradeFor(ctx.grading.bands, me.percent);
    const yearRows = ctx.year
      .map((y) => ({ name: y.exam.name, weight: y.exam.weight, percent: y.results.students.find((s) => s.student.id === studentId)?.percent ?? null }))
      .filter((y): y is { name: string; weight: number; percent: number } => y.percent != null);
    const yearPct = yearRows.length > 1 ? weightedPercent(yearRows) : null;
    const out: ReportCardData = {
      school: await letterheadOf(this.store, ctx.school),
      exam: { name: ctx.e.name, session: ctx.e.session.name, publishedOn: ctx.released },
      student: {
        name: me.student.name,
        admissionNo: me.student.admissionNo,
        section: me.student.section,
        rollNo: me.student.rollNo,
        dateOfBirth: isoDay(student.dateOfBirth),
        father: who("father"),
        mother: who("mother"),
        guardian: student.guardians[0]?.user.name ?? null,
      },
      subjects: me.subjects.map((s, i) => ({
        name: s.subject.name,
        max: s.max,
        value: s.value,
        flag: s.flag,
        percent: s.percent,
        grade: s.grade,
        classAverage: ctx.results.papers[i]?.average ?? null,
        highest: ctx.results.papers[i]?.highest ?? null,
        passed: s.passed,
      })),
      total: { value: me.total, max: me.max, percent: me.percent, grade: grade?.grade ?? null, remark: grade?.remark ?? null, passed: me.passed },
      attendance: days ? { attended: counted.present + counted.late, days, percent: attendancePercent(counted) } : null,
      year: yearPct != null ? { exams: yearRows, percent: yearPct, grade: gradeFor(ctx.grading.bands, yearPct)?.grade ?? null } : null,
      scale: { name: ctx.grading.name, bands: ctx.grading.bands },
      classTeacher: ctx.classTeacher.get(sectionId) ?? null,
      madeOn: ctx.today,
    };
    return out;
  }

  /** What a student's card says, as the worker would make it (for checking without the PDF). */
  async cardData(schoolId: string, examId: string, classId: string, studentId: string) {
    const ctx = await this.db.school(schoolId, (tx) => this.shared(tx, schoolId, examId, classId));
    if (!ctx) return null;
    const card = await this.db.school(schoolId, (tx) => tx.reportCard.findFirst({ where: { schoolId, examId, studentId }, select: { sectionId: true } }));
    return card ? this.db.school(schoolId, (tx) => this.data(tx, schoolId, ctx, studentId, card.sectionId)) : null;
  }

  /** Make the named cards of a class and keep them in the school's files. Runs in the worker; one card failing doesn't stop the rest. */
  async render(schoolId: string, examId: string, classId: string, cardIds: string[]) {
    const ctx = await this.db.school(schoolId, (tx) => this.shared(tx, schoolId, examId, classId));
    if (!ctx) return { skipped: true };
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-cards-"));
    let ready = 0;
    let failed = 0;
    try {
      for (const id of cardIds) {
        const card = await this.db.school(schoolId, (tx) =>
          tx.reportCard.findFirst({ where: { id, schoolId, examId }, select: { id: true, studentId: true, sectionId: true, fileId: true } }),
        );
        if (!card) continue;
        try {
          const data = await this.db.school(schoolId, (tx) => this.data(tx, schoolId, ctx, card.studentId, card.sectionId));
          if (!data) throw new Error("the student has no results in this exam");
          const pdf = await reportCardPdf(data);
          const file = path.join(dir, `${card.id}.pdf`);
          await fs.writeFile(file, pdf);
          const key = newKey(schoolId, "report-card", "pdf");
          await this.store.putFile(key, file, "application/pdf");
          const name = `Report card - ${data.student.name} - ${ctx.e.name} ${ctx.e.session.name}.pdf`.replace(/[^A-Za-z0-9 ._-]/g, "");
          await this.db.school(schoolId, async (tx) => {
            const f = await tx.file.create({
              data: { schoolId, key, purpose: "report-card", name, contentType: "application/pdf", size: pdf.length, replacesId: card.fileId },
            });
            if (card.fileId) await tx.file.update({ where: { id: card.fileId }, data: { deletedAt: new Date() } });
            await tx.reportCard.update({ where: { id: card.id }, data: { status: "ready", fileId: f.id, error: null, madeAt: new Date() } });
          });
          ready++;
        } catch (err) {
          failed++;
          const message = err instanceof Error ? err.message : String(err);
          this.log.warn(`School ${schoolId}: report card ${card.id} failed: ${message}`);
          await this.db.school(schoolId, (tx) => tx.reportCard.update({ where: { id: card.id }, data: { status: "failed", error: message.slice(0, 300) } }));
        }
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
    this.log.log(`School ${schoolId}: ${ready} report cards made for ${ctx.results.class.name} ${ctx.e.name}${failed ? `, ${failed} failed` : ""}`);
    return { ready, failed };
  }
}
