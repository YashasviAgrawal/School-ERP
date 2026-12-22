import { randomInt } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  type BlueprintBody,
  type BlueprintSection,
  type BlueprintSummary,
  type BlueprintView,
  type CardStatus,
  type Difficulty,
  type FileLink,
  type GenerateBody,
  type Mix,
  type PaperLayoutSection,
  type PaperLinks,
  type PaperSubjects,
  type PoolQuestion,
  type QuestionBody,
  type QuestionPage,
  type QuestionPaperSummary,
  type QuestionPaperView,
  type QuestionType,
  type QuestionView,
  blueprintTotal,
  drawPaper,
  shortfallMessage,
  supplyOf,
} from "@erp/contracts";
import type { Prisma } from "@erp/db";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { scopeOf } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { newKey } from "../files/keys";
import { letterheadOf } from "../files/pdf-kit";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { teachingOf } from "../syllabus/teaching";
import { paperPdf } from "./paper-pdf";

export const PAPER_JOB = "question-paper";
type PaperJob = { schoolId: string; paperId: string };
type Body<T extends z.ZodType> = z.output<T>;
type Pair = { classId: string; subjectId: string };
export type QuestionFilter = {
  classId?: string;
  subjectId?: string;
  chapterId?: string;
  type?: QuestionType;
  difficulty?: Difficulty;
  q?: string;
  cursor?: string;
  limit?: number;
};

const questionSelect = {
  id: true,
  type: true,
  marks: true,
  difficulty: true,
  text: true,
  options: true,
  answer: true,
  createdByName: true,
  updatedAt: true,
  class: { select: { id: true, name: true } },
  subject: { select: { id: true, name: true } },
  chapter: { select: { id: true, title: true } },
} satisfies Prisma.QuestionSelect;
type QuestionRow = Prisma.QuestionGetPayload<{ select: typeof questionSelect }>;

const blueprintInclude = {
  class: { select: { id: true, name: true } },
  subject: { select: { id: true, name: true } },
  _count: { select: { papers: true } },
} satisfies Prisma.PaperBlueprintInclude;
type BlueprintRow = Prisma.PaperBlueprintGetPayload<{ include: typeof blueprintInclude }>;

const paperSelect = {
  id: true,
  title: true,
  seed: true,
  layout: true,
  totalMarks: true,
  status: true,
  error: true,
  createdByName: true,
  createdAt: true,
  paperFileId: true,
  keyFileId: true,
} satisfies Prisma.GeneratedPaperSelect;
type PaperRow = Prisma.GeneratedPaperGetPayload<{ select: typeof paperSelect }>;

const notReady = (status: string, error: string | null) =>
  status === "failed"
    ? new AppError("PAPER_FAILED", `The PDFs couldn't be made${error ? ` (${error})` : ""}. Make the paper again.`, 409)
    : new AppError("PAPER_NOT_READY", "The PDFs are being made. They will be ready in a moment.", 409);

/**
 * The question bank and exam paper engine (Module 9, the "papers" add-on).
 * Teachers write questions for the classes and subjects they teach, by
 * syllabus chapter, type, marks and difficulty; a blueprint says how a
 * paper is built; "Make a paper" draws one from the bank (the same seed
 * draws the same paper) and the worker makes the paper and its answer key
 * as PDFs in the school's files. A paper keeps the questions as they were
 * drawn, so editing the bank later doesn't change it.
 */
@Injectable()
export class PapersService implements OnModuleInit {
  private readonly log = new Logger("Papers");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    processor("pdf", PAPER_JOB, (job) => {
      const d = job.data as PaperJob;
      return this.render(d.schoolId, d.paperId);
    });
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /* -------------------------------------------------------------- scope */

  /** The classes and subjects a member writes for: every one, or those they teach this year. */
  private async pairs(tx: Tx, c: SchoolCtx): Promise<Pair[] | null> {
    if (scopeOf(c.who, "papers.manage") === "all") return null;
    const session = await currentSession(tx, c.who.schoolId);
    const mine = (await teachingOf(tx, c.who.schoolId, session.id, c.who.membershipId)).filter((t) => t.subjectId);
    if (!mine.length) return [];
    const sections = await tx.section.findMany({
      where: { schoolId: c.who.schoolId, id: { in: mine.map((t) => t.sectionId) } },
      select: { id: true, classId: true },
    });
    const classOf = new Map(sections.map((s) => [s.id, s.classId]));
    const out = new Map<string, Pair>();
    for (const t of mine) {
      const classId = classOf.get(t.sectionId);
      if (classId) out.set(`${classId}:${t.subjectId}`, { classId, subjectId: t.subjectId! });
    }
    return [...out.values()];
  }

  private allowed(pairs: Pair[] | null, p: Pair) {
    return !pairs || pairs.some((x) => x.classId === p.classId && x.subjectId === p.subjectId);
  }

  /** A class of this year that has the subject; the member must teach it unless they write for every class. */
  private async checkPair(tx: Tx, c: SchoolCtx, p: Pair) {
    const schoolId = c.who.schoolId;
    const session = await currentSession(tx, schoolId);
    const k = await tx.schoolClass.findFirst({ where: { id: p.classId, schoolId, sessionId: session.id }, select: { id: true, name: true } });
    if (!k) throw Errors.notFound("Class");
    const cs = await tx.classSubject.findFirst({
      where: { schoolId, classId: p.classId, subjectId: p.subjectId },
      select: { subject: { select: { name: true } } },
    });
    if (!cs) throw Errors.validation(`${k.name} doesn't study this subject.`, { fields: { subjectId: "Not taught in this class." } });
    if (!this.allowed(await this.pairs(tx, c), p)) throw Errors.forbidden(`write questions and papers for ${k.name} ${cs.subject.name}: only its teachers do`);
    return { className: k.name, subjectName: cs.subject.name };
  }

  /** The chapters of a class's syllabus for a subject, in order. */
  private async chapters(tx: Tx, schoolId: string, p: Pair) {
    return tx.syllabusChapter.findMany({
      where: { schoolId, syllabus: { classId: p.classId, subjectId: p.subjectId } },
      orderBy: { position: "asc" },
      select: { id: true, title: true, position: true },
    });
  }

  /** The classes and subjects the member writes for (every one of this year, or those they teach), with what the bank holds. */
  subjects(c: SchoolCtx): Promise<PaperSubjects> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const pairs = await this.pairs(tx, c);
      if (pairs && !pairs.length) return { classes: [] };
      const mine = pairs ? { OR: pairs.map((p) => ({ classId: p.classId, subjectId: p.subjectId })) } : {};
      const [links, chapters, questions, blueprints] = await Promise.all([
        tx.classSubject.findMany({
          where: { schoolId, class: { sessionId: session.id }, ...mine },
          select: { classId: true, class: { select: { name: true, position: true } }, subject: { select: { id: true, name: true } } },
        }),
        tx.syllabusChapter.findMany({
          where: { schoolId, syllabus: { class: { sessionId: session.id }, ...mine } },
          orderBy: { position: "asc" },
          select: { id: true, title: true, syllabus: { select: { classId: true, subjectId: true } } },
        }),
        tx.question.groupBy({ by: ["classId", "subjectId"], where: { schoolId, ...mine }, _count: { _all: true }, orderBy: { classId: "asc" } }),
        tx.paperBlueprint.findMany({
          where: { schoolId, class: { sessionId: session.id }, ...mine },
          select: { classId: true, subjectId: true, _count: { select: { papers: true } } },
        }),
      ]);
      const key = (classId: string, subjectId: string) => `${classId}:${subjectId}`;
      const asked = new Map(questions.map((q) => [key(q.classId, q.subjectId), (q._count as { _all: number })._all]));
      const plans = new Map<string, { blueprints: number; papers: number }>();
      for (const b of blueprints) {
        const t = plans.get(key(b.classId, b.subjectId)) ?? { blueprints: 0, papers: 0 };
        t.blueprints++;
        t.papers += b._count.papers;
        plans.set(key(b.classId, b.subjectId), t);
      }
      const chaptersOf = new Map<string, { id: string; name: string }[]>();
      for (const ch of chapters) {
        const k = key(ch.syllabus.classId, ch.syllabus.subjectId);
        if (!chaptersOf.has(k)) chaptersOf.set(k, []);
        chaptersOf.get(k)!.push({ id: ch.id, name: ch.title });
      }
      const classes = new Map<string, PaperSubjects["classes"][number] & { position: number }>();
      for (const l of links) {
        if (!classes.has(l.classId)) classes.set(l.classId, { id: l.classId, name: l.class.name, position: l.class.position, subjects: [] });
        const k = key(l.classId, l.subject.id);
        classes.get(l.classId)!.subjects.push({
          id: l.subject.id,
          name: l.subject.name,
          questions: asked.get(k) ?? 0,
          blueprints: plans.get(k)?.blueprints ?? 0,
          papers: plans.get(k)?.papers ?? 0,
          chapters: chaptersOf.get(k) ?? [],
        });
      }
      return {
        classes: [...classes.values()]
          .sort((a, b) => a.position - b.position)
          .map(({ position: _p, ...k }) => ({ ...k, subjects: k.subjects.sort((a, b) => a.name.localeCompare(b.name)) })),
      };
    });
  }

  /* ---------------------------------------------------------- questions */

  private questionView(r: QuestionRow, used: Map<string, number>): QuestionView {
    return {
      id: r.id,
      class: r.class,
      subject: r.subject,
      chapter: r.chapter ? { id: r.chapter.id, name: r.chapter.title } : null,
      type: r.type,
      marks: r.marks,
      difficulty: r.difficulty,
      text: r.text,
      options: r.options,
      answer: r.answer,
      createdBy: r.createdByName,
      updatedAt: r.updatedAt.toISOString(),
      used: used.get(r.id) ?? 0,
    };
  }

  /** How many papers used each question, for the classes and subjects given. */
  private async usage(tx: Tx, schoolId: string, pairs: Pair[]) {
    const used = new Map<string, number>();
    if (!pairs.length) return used;
    const papers = await tx.generatedPaper.findMany({
      where: { schoolId, blueprint: { OR: pairs.map((p) => ({ classId: p.classId, subjectId: p.subjectId })) } },
      select: { layout: true },
    });
    for (const p of papers) for (const s of p.layout as PaperLayoutSection[]) for (const q of s.questions) used.set(q.id, (used.get(q.id) ?? 0) + 1);
    return used;
  }

  listQuestions(c: SchoolCtx, f: QuestionFilter): Promise<QuestionPage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const empty: QuestionPage = { items: [], nextCursor: null, total: 0, counts: { byType: {}, byDifficulty: {} } };
      for (const v of [f.classId, f.subjectId, f.chapterId]) if (v && !UUID.test(v)) return empty;
      const pairs = await this.pairs(tx, c);
      if (pairs && !pairs.length) return empty;
      const where: Prisma.QuestionWhereInput = {
        schoolId,
        ...(f.classId ? { classId: f.classId } : {}),
        ...(f.subjectId ? { subjectId: f.subjectId } : {}),
        ...(f.chapterId ? { chapterId: f.chapterId } : {}),
        ...(pairs ? { OR: pairs.map((p) => ({ classId: p.classId, subjectId: p.subjectId })) } : {}),
      };
      const filtered: Prisma.QuestionWhereInput = {
        ...where,
        ...(f.type ? { type: f.type } : {}),
        ...(f.difficulty ? { difficulty: f.difficulty } : {}),
        ...(f.q ? { text: { contains: f.q, mode: "insensitive" } } : {}),
      };
      const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
      const [rows, total, byType, byDifficulty] = await Promise.all([
        tx.question.findMany({
          where: { ...filtered, ...(f.cursor && UUID.test(f.cursor) ? { id: { lt: f.cursor } } : {}) },
          orderBy: { id: "desc" },
          take: limit + 1,
          select: questionSelect,
        }),
        tx.question.count({ where: filtered }),
        tx.question.groupBy({ by: ["type"], where, _count: { _all: true }, orderBy: { type: "asc" } }),
        tx.question.groupBy({ by: ["difficulty"], where, _count: { _all: true }, orderBy: { difficulty: "asc" } }),
      ]);
      const page = rows.slice(0, limit);
      const seen = new Map(page.map((r) => [`${r.class.id}:${r.subject.id}`, { classId: r.class.id, subjectId: r.subject.id }]));
      const used = await this.usage(tx, schoolId, [...seen.values()]);
      const tally = (list: { _count: unknown }[], key: "type" | "difficulty") =>
        Object.fromEntries(list.map((r) => [(r as Record<string, string>)[key], (r._count as { _all: number })._all]));
      return {
        items: page.map((r) => this.questionView(r, used)),
        nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
        total,
        counts: { byType: tally(byType, "type"), byDifficulty: tally(byDifficulty, "difficulty") },
      };
    });
  }

  private async checkQuestion(tx: Tx, c: SchoolCtx, body: Body<typeof QuestionBody>) {
    await this.checkPair(tx, c, body);
    if (body.chapterId) {
      const ok = (await this.chapters(tx, c.who.schoolId, body)).some((ch) => ch.id === body.chapterId);
      if (!ok) throw Errors.validation("Pick a chapter from this subject's syllabus.", { fields: { chapterId: "Not in the syllabus." } });
    }
  }

  private async findQuestion(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Question");
    const r = await tx.question.findFirst({ where: { id, schoolId: c.who.schoolId }, select: { ...questionSelect, classId: true, subjectId: true } });
    if (!r || !this.allowed(await this.pairs(tx, c), r)) throw Errors.notFound("Question");
    return r;
  }

  createQuestion(c: SchoolCtx, body: Body<typeof QuestionBody>): Promise<QuestionView> {
    return this.run(c, async (tx) => {
      await this.checkQuestion(tx, c, body);
      const me = await tx.membership.findFirstOrThrow({
        where: { id: c.who.membershipId, schoolId: c.who.schoolId },
        select: { user: { select: { name: true } } },
      });
      const r = await tx.question.create({
        data: { schoolId: c.who.schoolId, ...body, answer: body.answer || null, createdBy: c.who.membershipId, createdByName: me.user.name },
        select: questionSelect,
      });
      return this.questionView(r, new Map());
    });
  }

  updateQuestion(c: SchoolCtx, id: string, body: Body<typeof QuestionBody>): Promise<QuestionView> {
    return this.run(c, async (tx) => {
      const before = await this.findQuestion(tx, c, id);
      await this.checkQuestion(tx, c, body);
      const r = await tx.question.update({ where: { id: before.id }, data: { ...body, answer: body.answer || null }, select: questionSelect });
      return this.questionView(r, await this.usage(tx, c.who.schoolId, [body]));
    });
  }

  /** Remove a question from the bank; papers already made keep it. */
  removeQuestion(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const r = await this.findQuestion(tx, c, id);
      await tx.question.delete({ where: { id: r.id } });
      return { ok: true as const };
    });
  }

  /* --------------------------------------------------------- blueprints */

  /** Questions in syllabus order: by chapter, then oldest first (unchaptered last). */
  private async pool(tx: Tx, schoolId: string, p: Pair): Promise<PoolQuestion[]> {
    const rows = await tx.question.findMany({
      where: { schoolId, classId: p.classId, subjectId: p.subjectId },
      orderBy: [{ chapter: { position: "asc" } }, { createdAt: "asc" }],
      select: { id: true, type: true, marks: true, difficulty: true, chapterId: true },
    });
    return rows;
  }

  private plan(b: { sections: unknown; chapterIds: string[]; mix: unknown }) {
    return { sections: b.sections as BlueprintSection[], chapterIds: b.chapterIds, mix: b.mix as Mix };
  }

  private summary(b: BlueprintRow, pool: PoolQuestion[]): BlueprintSummary {
    const sections = b.sections as BlueprintSection[];
    return {
      id: b.id,
      name: b.name,
      class: b.class,
      subject: b.subject,
      minutes: b.minutes,
      totalMarks: blueprintTotal(sections),
      questions: sections.reduce((a, s) => a + s.count, 0),
      papers: b._count.papers,
      ready: supplyOf(pool, this.plan(b)).every((r) => r.short === 0),
      updatedAt: b.updatedAt.toISOString(),
    };
  }

  private paperSummary(p: PaperRow): QuestionPaperSummary {
    const layout = p.layout as PaperLayoutSection[];
    return {
      id: p.id,
      title: p.title,
      seed: p.seed,
      totalMarks: p.totalMarks,
      questions: layout.reduce((a, s) => a + s.questions.length, 0),
      status: p.status as CardStatus,
      error: p.error,
      createdBy: p.createdByName,
      createdAt: p.createdAt.toISOString(),
    };
  }

  listBlueprints(c: SchoolCtx, f: { classId?: string; subjectId?: string }): Promise<BlueprintSummary[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if ((f.classId && !UUID.test(f.classId)) || (f.subjectId && !UUID.test(f.subjectId))) return [];
      const pairs = await this.pairs(tx, c);
      if (pairs && !pairs.length) return [];
      const session = await currentSession(tx, schoolId);
      const rows = await tx.paperBlueprint.findMany({
        where: {
          schoolId,
          class: { sessionId: session.id },
          ...(f.classId ? { classId: f.classId } : {}),
          ...(f.subjectId ? { subjectId: f.subjectId } : {}),
          ...(pairs ? { OR: pairs.map((p) => ({ classId: p.classId, subjectId: p.subjectId })) } : {}),
        },
        include: blueprintInclude,
        orderBy: [{ class: { position: "asc" } }, { subject: { name: "asc" } }, { name: "asc" }],
      });
      const pools = new Map<string, PoolQuestion[]>();
      const out: BlueprintSummary[] = [];
      for (const b of rows) {
        const k = `${b.classId}:${b.subjectId}`;
        if (!pools.has(k)) pools.set(k, await this.pool(tx, schoolId, b));
        out.push(this.summary(b, pools.get(k)!));
      }
      return out;
    });
  }

  private async findBlueprint(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Blueprint");
    const b = await tx.paperBlueprint.findFirst({ where: { id, schoolId: c.who.schoolId }, include: blueprintInclude });
    if (!b || !this.allowed(await this.pairs(tx, c), b)) throw Errors.notFound("Blueprint");
    return b;
  }

  private async blueprintView(tx: Tx, c: SchoolCtx, b: BlueprintRow): Promise<BlueprintView> {
    const schoolId = c.who.schoolId;
    const pool = await this.pool(tx, schoolId, b);
    const chapters = await this.chapters(tx, schoolId, b);
    const recent = await tx.generatedPaper.findMany({ where: { schoolId, blueprintId: b.id }, orderBy: { createdAt: "desc" }, take: 20, select: paperSelect });
    const mix = b.mix as Mix;
    return {
      ...this.summary(b, pool),
      instructions: b.instructions,
      sections: b.sections as BlueprintSection[],
      chapters: chapters.filter((ch) => b.chapterIds.includes(ch.id)).map((ch) => ({ id: ch.id, name: ch.title })),
      mix: { easy: mix.easy, medium: mix.medium, hard: mix.hard },
      supply: supplyOf(pool, this.plan(b)),
      recent: recent.map((p) => this.paperSummary(p)),
    };
  }

  getBlueprint(c: SchoolCtx, id: string): Promise<BlueprintView> {
    return this.run(c, async (tx) => this.blueprintView(tx, c, await this.findBlueprint(tx, c, id)));
  }

  private async checkBlueprint(tx: Tx, c: SchoolCtx, body: Body<typeof BlueprintBody>, id?: string) {
    const { className, subjectName } = await this.checkPair(tx, c, body);
    const chapters = await this.chapters(tx, c.who.schoolId, body);
    const missing = body.chapterIds.find((x) => !chapters.some((ch) => ch.id === x));
    if (missing) throw Errors.validation("Pick chapters from this subject's syllabus.", { fields: { chapterIds: "Not in the syllabus." } });
    const clash = await tx.paperBlueprint.findFirst({
      where: {
        schoolId: c.who.schoolId,
        classId: body.classId,
        subjectId: body.subjectId,
        name: { equals: body.name, mode: "insensitive" },
        ...(id ? { id: { not: id } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw Errors.conflict("BLUEPRINT_EXISTS", `${className} ${subjectName} already has a blueprint called ${body.name}.`);
  }

  createBlueprint(c: SchoolCtx, body: Body<typeof BlueprintBody>): Promise<BlueprintView> {
    return this.run(c, async (tx) => {
      await this.checkBlueprint(tx, c, body);
      const b = await tx.paperBlueprint.create({
        data: { schoolId: c.who.schoolId, ...body, sections: body.sections, mix: body.mix, instructions: body.instructions || null },
        include: blueprintInclude,
      });
      return this.blueprintView(tx, c, b);
    });
  }

  updateBlueprint(c: SchoolCtx, id: string, body: Body<typeof BlueprintBody>): Promise<BlueprintView> {
    return this.run(c, async (tx) => {
      const before = await this.findBlueprint(tx, c, id);
      await this.checkBlueprint(tx, c, body, before.id);
      const b = await tx.paperBlueprint.update({
        where: { id: before.id },
        data: { ...body, sections: body.sections, mix: body.mix, instructions: body.instructions || null },
        include: blueprintInclude,
      });
      return this.blueprintView(tx, c, b);
    });
  }

  /** Remove a blueprint and the papers made from it (their PDFs go too). */
  removeBlueprint(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const b = await this.findBlueprint(tx, c, id);
      const papers = await tx.generatedPaper.findMany({
        where: { schoolId: c.who.schoolId, blueprintId: b.id },
        select: { paperFileId: true, keyFileId: true },
      });
      await tx.paperBlueprint.delete({ where: { id: b.id } });
      await this.dropFiles(
        tx,
        c.who.schoolId,
        papers.flatMap((p) => [p.paperFileId, p.keyFileId]),
      );
      return { ok: true as const };
    });
  }

  private async dropFiles(tx: Tx, schoolId: string, ids: (string | null)[]) {
    const list = ids.filter((x): x is string => Boolean(x));
    if (list.length) await tx.file.updateMany({ where: { schoolId, id: { in: list } }, data: { deletedAt: new Date() } });
  }

  /* ------------------------------------------------------------- papers */

  /** Draw a paper from the bank by the blueprint and queue its PDFs. */
  generate(c: SchoolCtx, blueprintId: string, body: Body<typeof GenerateBody>): Promise<QuestionPaperView> {
    const schoolId = c.who.schoolId;
    return this.run(c, async (tx) => {
      const b = await this.findBlueprint(tx, c, blueprintId);
      const plan = this.plan(b);
      const pool = await this.pool(tx, schoolId, b);
      // questions the last three papers of this blueprint used come last
      const last = await tx.generatedPaper.findMany({
        where: { schoolId, blueprintId: b.id },
        orderBy: { createdAt: "desc" },
        take: 3,
        select: { layout: true },
      });
      const recent = new Set(last.flatMap((p) => (p.layout as PaperLayoutSection[]).flatMap((s) => s.questions.map((q) => q.id))));
      const seed = body.seed ?? randomInt(1, 2_147_483_647);
      const draw = drawPaper(pool, plan, seed, body.seed ? undefined : recent);
      if (!draw.ok) throw Errors.validation(shortfallMessage(draw.short, plan.sections), { short: draw.short });
      const ids = draw.sections.flat();
      const rows = await tx.question.findMany({
        where: { schoolId, id: { in: ids } },
        select: { id: true, text: true, options: true, answer: true, marks: true, difficulty: true, chapter: { select: { title: true } } },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const layout: PaperLayoutSection[] = plan.sections.map((s, i) => ({
        title: s.title,
        type: s.type,
        marks: s.marks,
        questions: draw.sections[i]!.map((id) => {
          const q = byId.get(id)!;
          return { id: q.id, text: q.text, options: q.options, answer: q.answer, marks: q.marks, difficulty: q.difficulty, chapter: q.chapter?.title ?? null };
        }),
      }));
      const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
      const p = await tx.generatedPaper.create({
        data: {
          schoolId,
          blueprintId: b.id,
          title: body.title ?? b.name,
          seed,
          layout,
          totalMarks: blueprintTotal(plan.sections),
          status: "queued",
          createdBy: c.who.membershipId,
          createdByName: me.user.name,
        },
        select: paperSelect,
      });
      return this.paperView(b, p);
    }).then(async (view) => {
      await this.queue(schoolId, view.id);
      return view;
    });
  }

  private queue(schoolId: string, paperId: string) {
    return this.jobs.add("pdf", PAPER_JOB, { schoolId, paperId } satisfies PaperJob, { jobId: `question-paper-${paperId}-${Date.now()}` });
  }

  private paperView(b: BlueprintRow, p: PaperRow): QuestionPaperView {
    const sections = p.layout as PaperLayoutSection[];
    const mix = { easy: 0, medium: 0, hard: 0 };
    for (const s of sections) for (const q of s.questions) mix[q.difficulty]++;
    return {
      ...this.paperSummary(p),
      blueprint: { id: b.id, name: b.name },
      class: b.class,
      subject: b.subject,
      minutes: b.minutes,
      sections,
      mix,
    };
  }

  private async findPaper(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Paper");
    const p = await tx.generatedPaper.findFirst({ where: { id, schoolId: c.who.schoolId }, select: { ...paperSelect, blueprintId: true } });
    if (!p) throw Errors.notFound("Paper");
    const b = await tx.paperBlueprint.findFirst({ where: { id: p.blueprintId, schoolId: c.who.schoolId }, include: blueprintInclude });
    if (!b || !this.allowed(await this.pairs(tx, c), b)) throw Errors.notFound("Paper");
    return { p, b };
  }

  getPaper(c: SchoolCtx, id: string): Promise<QuestionPaperView> {
    return this.run(c, async (tx) => {
      const { p, b } = await this.findPaper(tx, c, id);
      return this.paperView(b, p);
    });
  }

  /** Five-minute links to the paper and its answer key. */
  async links(c: SchoolCtx, id: string): Promise<PaperLinks> {
    const r = await this.run(c, async (tx) => {
      const { p } = await this.findPaper(tx, c, id);
      const files = await tx.file.findMany({
        where: { schoolId: c.who.schoolId, id: { in: [p.paperFileId, p.keyFileId].filter((x): x is string => Boolean(x)) }, deletedAt: null },
      });
      return { p, paper: files.find((f) => f.id === p.paperFileId), key: files.find((f) => f.id === p.keyFileId) };
    });
    if (r.p.status !== "ready" || !r.paper || !r.key) throw notReady(r.p.status, r.p.error);
    const seconds = 5 * 60;
    const link = async (f: { key: string; name: string | null }): Promise<FileLink> => ({
      url: await this.store.signDownload(f.key, { fileName: f.name ?? "paper.pdf", inline: true, expiresInSec: seconds }),
      expiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
    });
    return { paper: await link(r.paper), key: await link(r.key) };
  }

  /** Make the PDFs again (after they failed, or the school's letterhead changed). */
  remake(c: SchoolCtx, id: string): Promise<QuestionPaperView> {
    const schoolId = c.who.schoolId;
    return this.run(c, async (tx) => {
      const { p, b } = await this.findPaper(tx, c, id);
      const saved = await tx.generatedPaper.update({ where: { id: p.id }, data: { status: "queued", error: null }, select: paperSelect });
      return this.paperView(b, saved);
    }).then(async (view) => {
      await this.queue(schoolId, view.id);
      return view;
    });
  }

  removePaper(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const { p } = await this.findPaper(tx, c, id);
      await tx.generatedPaper.delete({ where: { id: p.id } });
      await this.dropFiles(tx, c.who.schoolId, [p.paperFileId, p.keyFileId]);
      return { ok: true as const };
    });
  }

  /* ------------------------------------------------------------- worker */

  /** Make the paper and its answer key and keep them in the school's files. Runs in the worker. */
  async render(schoolId: string, paperId: string) {
    const loaded = await this.db.school(schoolId, async (tx) => {
      const p = await tx.generatedPaper.findFirst({
        where: { id: paperId, schoolId },
        select: {
          ...paperSelect,
          blueprint: { select: { minutes: true, instructions: true, class: { select: { name: true } }, subject: { select: { name: true } } } },
        },
      });
      if (!p) return null;
      const school = await tx.school.findUniqueOrThrow({
        where: { id: schoolId },
        select: { name: true, board: true, address: true, contact: true, brand: true },
      });
      return { p, school };
    });
    if (!loaded) return { skipped: true };
    const { p, school } = loaded;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-paper-"));
    try {
      const letterhead = await letterheadOf(this.store, school);
      const code = `Set ${String(p.seed % 10000).padStart(4, "0")}`;
      const base = {
        school: letterhead,
        title: p.title,
        className: p.blueprint.class.name,
        subject: p.blueprint.subject.name,
        minutes: p.blueprint.minutes,
        totalMarks: p.totalMarks,
        instructions: p.blueprint.instructions,
        sections: p.layout as PaperLayoutSection[],
        code,
      };
      const made: { id: string; size: number }[] = [];
      const stem = `${p.title} - ${p.blueprint.class.name} ${p.blueprint.subject.name} - ${code}`.replace(/[^A-Za-z0-9 ._-]/g, "");
      for (const key of [false, true]) {
        const pdf = await paperPdf({ ...base, key });
        const file = path.join(dir, key ? "key.pdf" : "paper.pdf");
        await fs.writeFile(file, pdf);
        const storeKey = newKey(schoolId, "exam-paper", "pdf");
        await this.store.putFile(storeKey, file, "application/pdf");
        const f = await this.db.school(schoolId, (tx) =>
          tx.file.create({
            data: {
              schoolId,
              key: storeKey,
              purpose: "exam-paper",
              name: `${stem}${key ? " - answer key" : ""}.pdf`,
              contentType: "application/pdf",
              size: pdf.length,
              replacesId: key ? p.keyFileId : p.paperFileId,
            },
            select: { id: true },
          }),
        );
        made.push({ id: f.id, size: pdf.length });
      }
      await this.db.school(schoolId, async (tx) => {
        await this.dropFiles(tx, schoolId, [p.paperFileId, p.keyFileId]);
        await tx.generatedPaper.update({ where: { id: p.id }, data: { status: "ready", paperFileId: made[0]!.id, keyFileId: made[1]!.id, error: null } });
      });
      this.log.log(`School ${schoolId}: paper ${p.id} ready (${made[0]!.size} + ${made[1]!.size} bytes)`);
      return { paper: made[0]!.size, key: made[1]!.size };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.db.school(schoolId, (tx) => tx.generatedPaper.update({ where: { id: p.id }, data: { status: "failed", error: message.slice(0, 300) } }));
      throw e;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
