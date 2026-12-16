import { Inject, Injectable } from "@nestjs/common";
import {
  type PaceChapter,
  type PaceStatus,
  type SaveSyllabus,
  type SectionPace,
  type SyllabusChapter,
  type SyllabusDetail,
  type SyllabusOverview,
  type TemplateDetail,
  type TemplateSummary,
  paceOf,
  sectionLabel,
} from "@erp/contracts";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { type SchoolCalendar, loadCalendar } from "../timetable/calendar";
import { type Teaching, paceClock, teaches, teachingOf } from "./teaching";

type Save = z.output<typeof SaveSyllabus>;
type SyllabusRow = {
  id: string;
  classId: string;
  subjectId: string;
  startsOn: Date | null;
  template: { id: string; title: string; board: string } | null;
  chapters: { id: string; unit: string | null; title: string; weeks: number; position: number; topics: { id: string; title: string; position: number }[] }[];
};

const syllabusInclude = {
  template: { select: { id: true, title: true, board: true } },
  chapters: { orderBy: { position: "asc" as const }, include: { topics: { orderBy: { position: "asc" as const } } } },
};

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * The syllabus (Module 8): shared templates, each class's own copy per
 * subject with planned weeks per chapter, and each section's pace from the
 * topics its teachers have finished in the daily log. "See syllabus
 * progress" shows a teacher their own sections; "Plan the syllabus" edits.
 */
/** Questions in the bank stay when their chapter goes: they lose the chapter, not their place in the bank. */
async function keepQuestions(tx: Tx, schoolId: string, chapterIds: string[]) {
  if (chapterIds.length) await tx.question.updateMany({ where: { schoolId, chapterId: { in: chapterIds } }, data: { chapterId: null } });
}

@Injectable()
export class SyllabusService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /** null: every section and subject; otherwise what this member teaches. */
  private async visible(tx: Tx, c: SchoolCtx, sessionId: string): Promise<Teaching[] | null> {
    if (scopeOf(c.who, "syllabus.view") === "all" || can(c.who, "syllabus.manage") || can(c.who, "homework.monitor")) return null;
    return teachingOf(tx, c.who.schoolId, sessionId, c.who.membershipId);
  }

  // -------------------------------------------------------------------------
  // Pace
  // -------------------------------------------------------------------------

  /** Topics each section has finished: section id → topic id → the first day it was finished. */
  private async finished(tx: Tx, schoolId: string, sectionIds: string[], topicIds?: string[]) {
    const rows = await tx.lessonTopic.findMany({
      where: { schoolId, finished: true, sectionId: { in: sectionIds }, ...(topicIds ? { topicId: { in: topicIds } } : {}) },
      select: { sectionId: true, topicId: true, log: { select: { date: true } } },
    });
    const out = new Map<string, Map<string, string>>();
    for (const r of rows) {
      const m = out.get(r.sectionId) ?? new Map<string, string>();
      const d = isoDay(r.log.date)!;
      if (!m.has(r.topicId) || d < m.get(r.topicId)!) m.set(r.topicId, d);
      out.set(r.sectionId, m);
    }
    return out;
  }

  /** The last day each section had a lesson logged in each subject: "section:subject" → date. */
  private async lastTaught(tx: Tx, schoolId: string, sectionIds: string[]) {
    const rows = await tx.lessonLog.groupBy({
      by: ["sectionId", "subjectId"],
      where: { schoolId, sectionId: { in: sectionIds }, subjectId: { not: null } },
      _max: { date: true },
    });
    return new Map(rows.map((r) => [`${r.sectionId}:${r.subjectId}`, isoDay(r._max.date)]));
  }

  private paceFor(
    cal: SchoolCalendar,
    syl: SyllabusRow,
    section: { id: string; label: string },
    done: Map<string, string> | undefined,
    last: string | null,
  ): SectionPace {
    const clock = paceClock(cal, syl.classId, isoDay(syl.startsOn) ?? cal.startsOn);
    const chapters: PaceChapter[] = syl.chapters.map((ch) => ({
      id: ch.id,
      title: ch.title,
      weeks: ch.weeks,
      topics: ch.topics.length,
      finished: ch.topics.filter((t) => done?.has(t.id)).length,
    }));
    return { section, pace: paceOf(chapters, clock.elapsedWeeks, { logged: last !== null }), lastTaught: last };
  }

  // -------------------------------------------------------------------------
  // The pacing board
  // -------------------------------------------------------------------------

  overview(c: SchoolCtx, classId?: string): Promise<SyllabusOverview> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const allowed = await this.visible(tx, c, cal.session.id);
      const classes = await tx.schoolClass.findMany({
        where: { schoolId, sessionId: cal.session.id, ...(classId && UUID.test(classId) ? { id: classId } : {}) },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        include: {
          sections: { orderBy: { name: "asc" }, select: { id: true, name: true } },
          subjects: { include: { subject: { select: { id: true, name: true, active: true } } } },
          syllabi: { include: syllabusInclude },
        },
      });
      const sectionIds = classes.flatMap((k) => k.sections.map((s) => s.id));
      const [done, last] = await Promise.all([this.finished(tx, schoolId, sectionIds), this.lastTaught(tx, schoolId, sectionIds)]);
      const totals = Object.fromEntries((["no_plan", "not_started", "behind", "on_track", "ahead", "done"] as PaceStatus[]).map((s) => [s, 0])) as Record<
        PaceStatus,
        number
      >;
      const out: SyllabusOverview["classes"] = [];
      for (const k of classes) {
        const subjects: SyllabusOverview["classes"][number]["subjects"] = [];
        const ordered = [...k.subjects].filter((s) => s.subject.active).sort((a, b) => a.subject.name.localeCompare(b.subject.name));
        for (const cs of ordered) {
          const sections = k.sections.filter((s) => !allowed || teaches(allowed, s.id, cs.subjectId));
          if (!sections.length) continue;
          const syl = k.syllabi.find((s) => s.subjectId === cs.subjectId) ?? null;
          const paces = syl
            ? sections.map((s) =>
                this.paceFor(cal, syl, { id: s.id, label: sectionLabel(k.name, s.name) }, done.get(s.id), last.get(`${s.id}:${cs.subjectId}`) ?? null),
              )
            : [];
          for (const p of paces) totals[p.pace.status] += 1;
          if (!syl) totals.no_plan += sections.length;
          subjects.push({
            subject: { id: cs.subject.id, name: cs.subject.name },
            syllabusId: syl?.id ?? null,
            template: syl?.template?.title ?? null,
            chapters: syl?.chapters.length ?? 0,
            topics: syl ? sum(syl.chapters.map((ch) => ch.topics.length)) : 0,
            weeks: syl ? sum(syl.chapters.map((ch) => ch.weeks)) : 0,
            sections: paces,
          });
        }
        if (subjects.length) out.push({ id: k.id, name: k.name, subjects });
      }
      return { today: cal.today, canEdit: can(c.who, "syllabus.manage"), classes: out, totals };
    });
  }

  // -------------------------------------------------------------------------
  // One class's syllabus for a subject
  // -------------------------------------------------------------------------

  private async classSubject(tx: Tx, c: SchoolCtx, sessionId: string, classId: string, subjectId: string) {
    if (!UUID.test(classId) || !UUID.test(subjectId)) throw Errors.notFound("Class subject");
    const schoolId = c.who.schoolId;
    const cs = await tx.classSubject.findFirst({
      where: { schoolId, classId, subjectId, class: { sessionId } },
      include: {
        class: { select: { id: true, name: true, sections: { orderBy: { name: "asc" }, select: { id: true, name: true } } } },
        subject: { select: { id: true, name: true } },
      },
    });
    if (!cs) throw Errors.notFound("Class subject");
    const allowed = await this.visible(tx, c, sessionId);
    const sections = cs.class.sections.filter((s) => !allowed || teaches(allowed, s.id, subjectId));
    if (!sections.length) throw Errors.notFound("Class subject");
    return { klass: cs.class, subject: cs.subject, sections: sections.map((s) => ({ id: s.id, label: sectionLabel(cs.class.name, s.name) })) };
  }

  detail(c: SchoolCtx, classId: string, subjectId: string): Promise<SyllabusDetail> {
    return this.run(c, (tx) => this.detailIn(tx, c, classId, subjectId));
  }

  private async detailIn(tx: Tx, c: SchoolCtx, classId: string, subjectId: string): Promise<SyllabusDetail> {
    const schoolId = c.who.schoolId;
    const cal = await loadCalendar(tx, schoolId);
    const cs = await this.classSubject(tx, c, cal.session.id, classId, subjectId);
    const syl = await tx.syllabus.findFirst({ where: { schoolId, classId, subjectId }, include: syllabusInclude });
    if (!syl) throw Errors.notFound("Syllabus");
    const topicIds = syl.chapters.flatMap((ch) => ch.topics.map((t) => t.id));
    const allSections = cs.klass.sections.map((s) => ({ id: s.id, label: sectionLabel(cs.klass.name, s.name) }));
    const [done, last, taught] = await Promise.all([
      this.finished(
        tx,
        schoolId,
        allSections.map((s) => s.id),
        topicIds,
      ),
      this.lastTaught(
        tx,
        schoolId,
        cs.sections.map((s) => s.id),
      ),
      tx.lessonTopic.findMany({ where: { schoolId, topicId: { in: topicIds } }, distinct: ["topicId"], select: { topicId: true } }),
    ]);
    const taughtSet = new Set(taught.map((t) => t.topicId));
    const clock = paceClock(cal, classId, isoDay(syl.startsOn) ?? cal.startsOn);
    let upTo = 0;
    const chapters: SyllabusChapter[] = syl.chapters.map((ch) => {
      upTo += ch.weeks;
      return {
        id: ch.id,
        unit: ch.unit,
        title: ch.title,
        weeks: ch.weeks,
        plannedBy: clock.dayAfterWeeks(upTo),
        topics: ch.topics.map((t) => ({
          id: t.id,
          title: t.title,
          finishedIn: allSections.filter((s) => done.get(s.id)?.has(t.id)).map((s) => s.label),
          taught: taughtSet.has(t.id),
        })),
      };
    });
    return {
      id: syl.id,
      class: { id: cs.klass.id, name: cs.klass.name },
      subject: cs.subject,
      template: syl.template,
      startsOn: clock.start,
      startsOnSet: !!syl.startsOn,
      yearEndsOn: cal.endsOn,
      weeksInYear: clock.weeksInYear,
      chapters,
      sections: cs.sections.map((s) => this.paceFor(cal, syl, s, done.get(s.id), last.get(`${s.id}:${subjectId}`) ?? null)),
      canEdit: can(c.who, "syllabus.manage"),
    };
  }

  /**
   * Save a class's syllabus for a subject as written (made on first save).
   * Chapters and topics keep their ids, so what has been taught stays
   * linked; a topic that has been taught can be renamed or moved to another
   * chapter, but not removed.
   */
  save(c: SchoolCtx, classId: string, subjectId: string, input: Save): Promise<SyllabusDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const cs = await this.classSubject(tx, c, cal.session.id, classId, subjectId);
      if (input.startsOn && (input.startsOn < cal.startsOn || input.startsOn > cal.endsOn))
        throw Errors.validation(`Start within ${cal.session.name} (${cal.startsOn} to ${cal.endsOn}).`);
      const existing = await tx.syllabus.findFirst({ where: { schoolId, classId, subjectId }, include: syllabusInclude });
      const before = existing ? this.summary(existing) : null;
      const syl =
        existing ?? (await tx.syllabus.create({ data: { schoolId, classId, subjectId, startsOn: dayDate(input.startsOn) }, include: syllabusInclude }));
      if (existing) await tx.syllabus.update({ where: { id: syl.id }, data: { startsOn: dayDate(input.startsOn) } });
      await this.write(tx, schoolId, syl, input.chapters);
      await auditBy(tx, c, {
        action: existing ? "syllabus.update" : "syllabus.create",
        entity: "syllabus",
        entityId: syl.id,
        subject: `${cs.klass.name} ${cs.subject.name}`,
        before,
        after: {
          chapters: input.chapters.length,
          topics: sum(input.chapters.map((ch) => ch.topics.length)),
          weeks: sum(input.chapters.map((ch) => ch.weeks)),
          ...(input.startsOn ? { starts: input.startsOn } : {}),
        },
      });
      return this.detailIn(tx, c, classId, subjectId);
    });
  }

  private summary(s: SyllabusRow) {
    return {
      chapters: s.chapters.length,
      topics: sum(s.chapters.map((ch) => ch.topics.length)),
      weeks: sum(s.chapters.map((ch) => ch.weeks)),
      ...(s.startsOn ? { starts: isoDay(s.startsOn) } : {}),
    };
  }

  /** Bring the stored chapters and topics in line with the input, keeping ids. */
  private async write(tx: Tx, schoolId: string, syl: SyllabusRow, chapters: Save["chapters"]) {
    const oldChapters = new Map(syl.chapters.map((ch) => [ch.id, ch]));
    const oldTopics = new Map(syl.chapters.flatMap((ch) => ch.topics.map((t) => [t.id, { ...t, chapter: ch.title }])));
    const keepChapters = new Set<string>();
    const keepTopics = new Set<string>();
    for (const ch of chapters) {
      if (ch.id && !oldChapters.has(ch.id)) throw Errors.notFound("Chapter");
      if (ch.id) keepChapters.add(ch.id);
      for (const t of ch.topics) {
        if (t.id && !oldTopics.has(t.id)) throw Errors.notFound("Topic");
        if (t.id) {
          if (keepTopics.has(t.id)) throw Errors.validation(`"${t.title}" is in the syllabus twice.`);
          keepTopics.add(t.id);
        }
      }
    }
    const dropped = [...oldTopics.keys()].filter((id) => !keepTopics.has(id));
    if (dropped.length) {
      const taught = await tx.lessonTopic.findFirst({
        where: { schoolId, topicId: { in: dropped } },
        select: { topicId: true, log: { select: { section: { select: { name: true, class: { select: { name: true } } } } } } },
      });
      if (taught) {
        const t = oldTopics.get(taught.topicId)!;
        throw Errors.conflict(
          "TOPIC_TAUGHT",
          `"${t.title}" has been taught in ${sectionLabel(taught.log.section.class.name, taught.log.section.name)}, so it can't be removed. Rename it or move it to another chapter instead.`,
        );
      }
      await tx.syllabusTopic.deleteMany({ where: { schoolId, id: { in: dropped } } });
    }
    const droppedChapters = [...oldChapters.keys()].filter((id) => !keepChapters.has(id));
    await keepQuestions(tx, schoolId, droppedChapters);
    if (droppedChapters.length) {
      // topics kept from a removed chapter move to their new chapter below; detach them first
      await tx.syllabusChapter.deleteMany({ where: { schoolId, id: { in: droppedChapters }, topics: { none: { id: { in: [...keepTopics] } } } } });
    }
    for (const [i, ch] of chapters.entries()) {
      const data = { position: i, unit: ch.unit, title: ch.title, weeks: ch.weeks };
      const chapterId = ch.id
        ? (await tx.syllabusChapter.update({ where: { id: ch.id }, data, select: { id: true } })).id
        : (await tx.syllabusChapter.create({ data: { schoolId, syllabusId: syl.id, ...data }, select: { id: true } })).id;
      for (const [j, t] of ch.topics.entries()) {
        if (t.id) await tx.syllabusTopic.update({ where: { id: t.id }, data: { chapterId, position: j, title: t.title } });
        else await tx.syllabusTopic.create({ data: { schoolId, chapterId, position: j, title: t.title } });
      }
    }
    // chapters removed whose kept topics have now moved away
    if (droppedChapters.length) await tx.syllabusChapter.deleteMany({ where: { schoolId, id: { in: droppedChapters } } });
  }

  /** Copy a template into the class's syllabus for the subject (replacing one nobody has taught from yet). */
  adopt(c: SchoolCtx, classId: string, subjectId: string, templateId: string): Promise<SyllabusDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const cs = await this.classSubject(tx, c, cal.session.id, classId, subjectId);
      const tpl = await tx.syllabusTemplate.findUnique({
        where: { id: templateId },
        include: { chapters: { orderBy: { position: "asc" }, include: { topics: { orderBy: { position: "asc" } } } } },
      });
      if (!tpl) throw Errors.notFound("Template");
      const existing = await tx.syllabus.findFirst({ where: { schoolId, classId, subjectId }, include: syllabusInclude });
      if (existing) {
        const ids = existing.chapters.flatMap((ch) => ch.topics.map((t) => t.id));
        if (ids.length && (await tx.lessonTopic.count({ where: { schoolId, topicId: { in: ids } } })))
          throw Errors.conflict(
            "SYLLABUS_TAUGHT",
            `Lessons have been logged from ${cs.klass.name}'s ${cs.subject.name} syllabus. Edit it instead of replacing it.`,
          );
        await keepQuestions(
          tx,
          schoolId,
          existing.chapters.map((ch) => ch.id),
        );
        await tx.syllabus.delete({ where: { id: existing.id } });
      }
      const syl = await tx.syllabus.create({ data: { schoolId, classId, subjectId, templateId: tpl.id } });
      for (const ch of tpl.chapters) {
        const row = await tx.syllabusChapter.create({
          data: { schoolId, syllabusId: syl.id, position: ch.position, unit: ch.unit, title: ch.title, weeks: ch.weeks },
        });
        if (ch.topics.length)
          await tx.syllabusTopic.createMany({ data: ch.topics.map((t) => ({ schoolId, chapterId: row.id, position: t.position, title: t.title })) });
      }
      await auditBy(tx, c, {
        action: "syllabus.adopt",
        entity: "syllabus",
        entityId: syl.id,
        subject: `${cs.klass.name} ${cs.subject.name}`,
        before: existing ? this.summary(existing) : null,
        after: {
          template: `${tpl.board} ${tpl.title}`,
          chapters: tpl.chapters.length,
          topics: sum(tpl.chapters.map((ch) => ch.topics.length)),
          weeks: sum(tpl.chapters.map((ch) => ch.weeks)),
        },
      });
      return this.detailIn(tx, c, classId, subjectId);
    });
  }

  remove(c: SchoolCtx, classId: string, subjectId: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const cs = await this.classSubject(tx, c, session.id, classId, subjectId);
      const syl = await tx.syllabus.findFirst({ where: { schoolId, classId, subjectId }, include: syllabusInclude });
      if (!syl) throw Errors.notFound("Syllabus");
      const ids = syl.chapters.flatMap((ch) => ch.topics.map((t) => t.id));
      if (ids.length && (await tx.lessonTopic.count({ where: { schoolId, topicId: { in: ids } } })))
        throw Errors.conflict("SYLLABUS_TAUGHT", "Lessons have been logged from this syllabus, so it can't be removed.");
      await keepQuestions(
        tx,
        schoolId,
        syl.chapters.map((ch) => ch.id),
      );
      await tx.syllabus.delete({ where: { id: syl.id } });
      await auditBy(tx, c, {
        action: "syllabus.delete",
        entity: "syllabus",
        entityId: syl.id,
        subject: `${cs.klass.name} ${cs.subject.name}`,
        before: this.summary(syl),
      });
      return { ok: true as const };
    });
  }

  // -------------------------------------------------------------------------
  // Templates
  // -------------------------------------------------------------------------

  templates(c: SchoolCtx, q: { classId?: string; subjectId?: string; q?: string }): Promise<TemplateSummary[]> {
    return this.run(c, async (tx) => {
      const want = await this.wanted(tx, c, q.classId, q.subjectId);
      const rows = await tx.syllabusTemplate.findMany({
        where: q.q
          ? {
              OR: [
                { title: { contains: q.q, mode: "insensitive" } },
                { subject: { contains: q.q, mode: "insensitive" } },
                { className: { contains: q.q, mode: "insensitive" } },
                { board: { contains: q.q, mode: "insensitive" } },
              ],
            }
          : {},
        include: { chapters: { select: { weeks: true, _count: { select: { topics: true } } } } },
        orderBy: [{ board: "asc" }, { className: "asc" }, { subject: "asc" }, { title: "asc" }],
      });
      const out = rows.map((t) => this.templateSummary(t, want));
      // the ones that fit this class and subject first
      return [...out.filter((t) => t.match), ...out.filter((t) => !t.match)];
    });
  }

  template(c: SchoolCtx, id: string, q: { classId?: string; subjectId?: string }): Promise<TemplateDetail> {
    if (!UUID.test(id)) throw Errors.notFound("Template");
    return this.run(c, async (tx) => {
      const want = await this.wanted(tx, c, q.classId, q.subjectId);
      const t = await tx.syllabusTemplate.findUnique({
        where: { id },
        include: { chapters: { orderBy: { position: "asc" }, include: { topics: { orderBy: { position: "asc" } } } } },
      });
      if (!t) throw Errors.notFound("Template");
      const summary = this.templateSummary({ ...t, chapters: t.chapters.map((ch) => ({ weeks: ch.weeks, _count: { topics: ch.topics.length } })) }, want);
      return {
        ...summary,
        chapters: t.chapters.map((ch) => ({ unit: ch.unit, title: ch.title, weeks: ch.weeks, topics: ch.topics.map((x) => x.title) })),
      };
    });
  }

  /** The board, class and subject a template should match, from the school and the class subject being set up. */
  private async wanted(tx: Tx, c: SchoolCtx, classId?: string, subjectId?: string) {
    const schoolId = c.who.schoolId;
    const [school, klass, subject] = await Promise.all([
      tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { board: true } }),
      classId && UUID.test(classId) ? tx.schoolClass.findFirst({ where: { schoolId, id: classId }, select: { name: true } }) : null,
      subjectId && UUID.test(subjectId) ? tx.subject.findFirst({ where: { schoolId, id: subjectId }, select: { name: true } }) : null,
    ]);
    return { board: norm(school.board), className: norm(klass?.name), subject: norm(subject?.name) };
  }

  private templateSummary(
    t: {
      id: string;
      board: string;
      className: string;
      subject: string;
      title: string;
      notes: string | null;
      chapters: { weeks: number; _count: { topics: number } }[];
    },
    want: { board: string; className: string; subject: string },
  ): TemplateSummary {
    return {
      id: t.id,
      board: t.board,
      className: t.className,
      subject: t.subject,
      title: t.title,
      notes: t.notes,
      chapterCount: t.chapters.length,
      topicCount: sum(t.chapters.map((ch) => ch._count.topics)),
      weeks: sum(t.chapters.map((ch) => ch.weeks)),
      match:
        !!want.className &&
        !!want.subject &&
        norm(t.className) === want.className &&
        norm(t.subject) === want.subject &&
        (!want.board || norm(t.board) === want.board),
    };
  }
}
