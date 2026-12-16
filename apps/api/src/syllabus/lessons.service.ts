import { Inject, Injectable } from "@nestjs/common";
import {
  type DayPeriod,
  type FileRef,
  HomeworkBody,
  HomeworkInput,
  type HomeworkList,
  type HomeworkView,
  IsoDate,
  type LessonDayReview,
  type LessonForm,
  type LessonView,
  type MyHomework,
  type MyLessonDay,
  type SaveLesson,
  dayOfWeek,
  sectionLabel,
  toHhmm,
} from "@erp/contracts";
import type { z } from "zod";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notify/notify.service";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";
import { myStudent } from "../timetable/family";
import { teaches, teachingDays, teachingOf } from "./teaching";

type Lesson = z.output<typeof SaveLesson>;
type HomeworkIn = z.output<typeof HomeworkInput>;
type HomeworkFull = z.output<typeof HomeworkBody>;
type Section = { id: string; classId: string; label: string };

const homeworkInclude = {
  section: { select: { id: true, name: true, class: { select: { name: true } } } },
  subject: { select: { id: true, name: true } },
  attachments: { orderBy: { position: "asc" as const }, include: { file: true } },
};
const logInclude = {
  section: { select: { id: true, name: true, class: { select: { name: true } } } },
  subject: { select: { id: true, name: true } },
  topics: { include: { topic: { select: { id: true, title: true, position: true, chapter: { select: { title: true, position: true } } } } } },
  homework: { include: homeworkInclude, take: 1, orderBy: { createdAt: "asc" as const } },
};

/** "Fri, 18 Dec" */
const shortDay = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/**
 * The daily log and homework (Module 8). A teacher logs each period they
 * take: the topics covered, which of them are finished, a note for the
 * principal and any homework set. Finished topics move the section's pace
 * (see SyllabusService). Homework reaches the section's students and parents
 * in the app the day it is set. "Write the daily log" covers a teacher's own
 * sections; "Review every class's daily log" shows every period, logged or not.
 */
@Injectable()
export class LessonsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly files: FilesService,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private allSections(c: SchoolCtx) {
    return scopeOf(c.who, "homework.post") === "all";
  }

  private async myName(tx: Tx, c: SchoolCtx) {
    const m = await tx.membership.findFirstOrThrow({
      where: { id: c.who.membershipId, schoolId: c.who.schoolId },
      select: { user: { select: { name: true } } },
    });
    return m.user.name;
  }

  private async section(tx: Tx, schoolId: string, sessionId: string, id: string): Promise<Section> {
    if (!UUID.test(id)) throw Errors.notFound("Section");
    const s = await tx.section.findFirst({
      where: { id, schoolId, class: { sessionId } },
      select: { id: true, classId: true, name: true, class: { select: { name: true } } },
    });
    if (!s) throw Errors.notFound("Section");
    return { id: s.id, classId: s.classId, label: sectionLabel(s.class.name, s.name) };
  }

  /** The section, if this member may write its log or homework (in the subject, when given). */
  private async writable(tx: Tx, c: SchoolCtx, cal: SchoolCalendar, sectionId: string, subjectId: string | null): Promise<Section> {
    const s = await this.section(tx, c.who.schoolId, cal.session.id, sectionId);
    if (subjectId) {
      if (!UUID.test(subjectId)) throw Errors.notFound("Subject");
      const taught = await tx.classSubject.findFirst({ where: { schoolId: c.who.schoolId, classId: s.classId, subjectId }, select: { id: true } });
      if (!taught) throw Errors.validation(`${s.label} doesn't study that subject this year.`);
    }
    if (this.allSections(c)) return s;
    const mine = await teachingOf(tx, c.who.schoolId, cal.session.id, c.who.membershipId);
    if (!teaches(mine, s.id, subjectId)) throw Errors.notFound("Section");
    return s;
  }

  private checkDay(cal: SchoolCalendar, s: Section, date: string) {
    if (!IsoDate.safeParse(date).success) throw Errors.validation("Use a date like 2026-12-16.");
    const st = cal.state(s.classId, date);
    if (st.state === "future") throw Errors.validation("Lessons are logged on the day or after, not before.");
    if (st.state !== "open") throw Errors.validation(`${s.label} has no lessons on ${shortDay(date)}: ${st.reason}.`);
  }

  // -------------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------------

  private async fileRefs(
    tx: Tx,
    schoolId: string,
    rows: { file: { id: string; name: string | null; purpose: string; contentType: string; size: number; createdAt: Date } }[],
  ) {
    return Promise.all(
      rows.map(async (a): Promise<FileRef> => ({
        id: a.file.id,
        name: a.file.name,
        purpose: a.file.purpose,
        contentType: a.file.contentType,
        size: a.file.size,
        createdAt: a.file.createdAt.toISOString(),
        url: await this.files.downloadUrl(tx, schoolId, a.file.id, { inline: true }),
      })),
    );
  }

  private async homeworkView(
    tx: Tx,
    c: SchoolCtx,
    h: {
      id: string;
      title: string;
      details: string | null;
      setOn: Date;
      dueOn: Date | null;
      setByName: string;
      logId: string | null;
      membershipId: string | null;
      section: { id: string; name: string; class: { name: string } };
      subject: { id: string; name: string } | null;
      attachments: { file: { id: string; name: string | null; purpose: string; contentType: string; size: number; createdAt: Date } }[];
    },
  ): Promise<HomeworkView> {
    return {
      id: h.id,
      section: { id: h.section.id, label: sectionLabel(h.section.class.name, h.section.name) },
      subject: h.subject,
      title: h.title,
      details: h.details,
      setOn: isoDay(h.setOn)!,
      dueOn: isoDay(h.dueOn),
      setBy: h.setByName,
      fromLog: !!h.logId,
      files: await this.fileRefs(tx, c.who.schoolId, h.attachments),
      mine: c.who.audience === "staff" && (h.membershipId === c.who.membershipId || this.allSections(c)),
    };
  }

  private async lessonView(tx: Tx, c: SchoolCtx, l: Awaited<ReturnType<typeof this.loadLogs>>[number]): Promise<LessonView> {
    const topics = [...l.topics].sort((a, b) => a.topic.chapter.position - b.topic.chapter.position || a.topic.position - b.topic.position);
    return {
      id: l.id,
      section: { id: l.section.id, label: sectionLabel(l.section.class.name, l.section.name) },
      subject: l.subject,
      date: isoDay(l.date)!,
      periodNo: l.periodNo,
      teacher: l.teacherName,
      topics: topics.map((t) => ({ id: t.topic.id, title: t.topic.title, chapter: t.topic.chapter.title, finished: t.finished })),
      notes: l.notes,
      homework: l.homework[0] ? await this.homeworkView(tx, c, l.homework[0]) : null,
      updatedAt: l.updatedAt.toISOString(),
      mine: l.membershipId === c.who.membershipId || this.allSections(c),
    };
  }

  private loadLogs(tx: Tx, where: object) {
    return tx.lessonLog.findMany({ where, include: logInclude, orderBy: [{ date: "desc" }, { periodNo: "asc" }, { createdAt: "asc" }] });
  }

  // -------------------------------------------------------------------------
  // A teacher's day and the principal's review
  // -------------------------------------------------------------------------

  /** The timetable periods of a day (one teacher's, or every section's), with their logs. */
  private async periodsOn(tx: Tx, c: SchoolCtx, cal: SchoolCalendar, date: string, opts: { membershipId?: string; sectionId?: string }) {
    const schoolId = c.who.schoolId;
    const day = dayOfWeek(date);
    const slots = await tx.timetableSlot.findMany({
      where: {
        schoolId,
        day,
        section: { class: { sessionId: cal.session.id } },
        ...(opts.membershipId ? { membershipId: opts.membershipId } : {}),
        ...(opts.sectionId ? { sectionId: opts.sectionId } : {}),
      },
      include: {
        section: { select: { id: true, classId: true, name: true, class: { select: { name: true } } } },
        subject: { select: { id: true, name: true } },
        membership: { select: { id: true, user: { select: { name: true } } } },
      },
    });
    // a day to come shows its periods too (nothing to log yet)
    const open = slots.filter((s) => ["open", "future"].includes(cal.state(s.section.classId, date).state));
    const logs = await tx.lessonLog.findMany({
      where: { schoolId, date: dayDate(date)!, sectionId: { in: [...new Set(open.map((s) => s.sectionId))] }, periodNo: { not: null } },
      select: {
        id: true,
        sectionId: true,
        periodNo: true,
        teacherName: true,
        topics: { select: { finished: true } },
        homework: { select: { id: true }, take: 1 },
      },
    });
    const logOf = new Map(logs.map((l) => [`${l.sectionId}:${l.periodNo}`, l]));
    const mine = this.allSections(c) || !can(c.who, "homework.post") ? null : await teachingOf(tx, schoolId, cal.session.id, c.who.membershipId);
    const out: (DayPeriod & { membershipId: string | null })[] = [];
    for (const s of open) {
      const time = cal.wingOf(s.section.classId)?.times.get(s.periodNo);
      if (!time) continue;
      const l = logOf.get(`${s.sectionId}:${s.periodNo}`);
      const mayWrite =
        can(c.who, "homework.post") && (this.allSections(c) || s.membershipId === c.who.membershipId || (!!mine && teaches(mine, s.sectionId, s.subjectId)));
      out.push({
        membershipId: s.membershipId,
        section: { id: s.section.id, label: sectionLabel(s.section.class.name, s.section.name) },
        subject: s.subject,
        label: s.label,
        periodNo: s.periodNo,
        starts: toHhmm(time.start),
        ends: toHhmm(time.end),
        teacher: s.membership?.user.name ?? null,
        log: l
          ? { id: l.id, topics: l.topics.length, finished: l.topics.filter((t) => t.finished).length, homework: l.homework.length > 0, teacher: l.teacherName }
          : null,
        canLog: mayWrite && date <= cal.today && (!!s.subjectId || !!l),
      });
    }
    return out.sort((a, b) => a.starts.localeCompare(b.starts) || a.section.label.localeCompare(b.section.label, "en", { numeric: true }));
  }

  myDay(c: SchoolCtx, date?: string): Promise<MyLessonDay> {
    if (c.who.audience !== "staff") throw Errors.forbidden("keep a daily log");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const day = date ?? cal.today;
      if (!IsoDate.safeParse(day).success) throw Errors.validation("Use a date like 2026-12-16.");
      const periods = (await this.periodsOn(tx, c, cal, day, { membershipId: c.who.membershipId })).map(({ membershipId: _m, ...p }) => p);
      const extra = await this.loadLogs(tx, { schoolId, date: dayDate(day)!, membershipId: c.who.membershipId, periodNo: null });
      let closed: string | null = null;
      if (!periods.length) {
        const holiday = cal.holidays.find((h) => h.startsOn <= day && day <= h.endsOn && !h.classIds.length);
        const anyDay = cal.wings.length ? cal.wings.some((w) => w.days.includes(dayOfWeek(day))) : dayOfWeek(day) !== 7;
        closed =
          day < cal.startsOn || day > cal.endsOn
            ? `Outside the ${cal.session.name} academic year`
            : holiday
              ? holiday.title
              : !anyDay
                ? "Not a school day"
                : null;
      }
      const subjectPeriods = periods.filter((p) => p.subject);
      const teaches = await tx.teacherAssignment.findMany({
        where: {
          schoolId,
          membershipId: c.who.membershipId,
          kind: "subject_teacher",
          subjectId: { not: null },
          section: { class: { sessionId: cal.session.id } },
        },
        include: { section: { include: { class: { select: { name: true } } } }, subject: { select: { id: true, name: true } } },
      });
      return {
        date: day,
        today: cal.today,
        closed,
        periods,
        extra: await Promise.all(extra.map((l) => this.lessonView(tx, c, l))),
        logged: subjectPeriods.filter((p) => p.log).length,
        toLog: day <= cal.today ? subjectPeriods.filter((p) => !p.log).length : 0,
        teaches: teaches
          .filter((a) => a.subject)
          .map((a) => ({ section: { id: a.section.id, label: sectionLabel(a.section.class.name, a.section.name) }, subject: a.subject! }))
          .sort((a, b) => a.section.label.localeCompare(b.section.label, "en", { numeric: true }) || a.subject.name.localeCompare(b.subject.name)),
      };
    });
  }

  review(c: SchoolCtx, date?: string, sectionId?: string): Promise<LessonDayReview> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const day = date ?? cal.today;
      if (!IsoDate.safeParse(day).success) throw Errors.validation("Use a date like 2026-12-16.");
      if (sectionId) await this.section(tx, schoolId, cal.session.id, sectionId);
      const periods = (await this.periodsOn(tx, c, cal, day, { sectionId })).filter((p) => p.subject);
      const logs = await this.loadLogs(tx, { schoolId, date: dayDate(day)!, ...(sectionId ? { sectionId } : {}) });
      const byTeacher = new Map<string, LessonDayReview["teachers"][number]>();
      for (const p of periods) {
        const key = p.membershipId ?? "none";
        const t = byTeacher.get(key) ?? { membershipId: p.membershipId, name: p.teacher ?? "No teacher set", periods: 0, logged: 0, missing: [] };
        t.periods += 1;
        if (p.log) t.logged += 1;
        else if (day <= cal.today) {
          const { membershipId: _m, ...rest } = p;
          t.missing.push(rest);
        }
        byTeacher.set(key, t);
      }
      const teachers = [...byTeacher.values()].sort((a, b) => b.missing.length - a.missing.length || a.name.localeCompare(b.name));
      const logged = periods.filter((p) => p.log).length;
      return {
        date: day,
        today: cal.today,
        totals: {
          periods: periods.length,
          logged,
          missing: day <= cal.today ? periods.length - logged : 0,
          homework: await tx.homework.count({ where: { schoolId, setOn: dayDate(day)!, ...(sectionId ? { sectionId } : {}) } }),
        },
        teachers,
        logs: await Promise.all(logs.map((l) => this.lessonView(tx, c, l))),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Logging a lesson
  // -------------------------------------------------------------------------

  form(c: SchoolCtx, q: { sectionId: string; subjectId?: string; date: string; periodNo?: number }): Promise<LessonForm> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const s = await this.section(tx, schoolId, cal.session.id, q.sectionId);
      const existing = q.periodNo ? (await this.loadLogs(tx, { schoolId, sectionId: s.id, date: dayDate(q.date)!, periodNo: q.periodNo }))[0] : undefined;
      let subjectId = q.subjectId ?? existing?.subject?.id ?? null;
      if (!subjectId && q.periodNo) {
        const slot = await tx.timetableSlot.findFirst({
          where: { schoolId, sectionId: s.id, day: dayOfWeek(q.date), periodNo: q.periodNo },
          select: { subjectId: true },
        });
        subjectId = slot?.subjectId ?? null;
      }
      let canLog = true;
      try {
        await this.writable(tx, c, cal, s.id, subjectId);
        this.checkDay(cal, s, q.date);
        if (existing && existing.membershipId !== c.who.membershipId && !this.allSections(c)) canLog = false;
      } catch (e) {
        if (!can(c.who, "homework.monitor")) throw e;
        canLog = false;
      }
      const subject = subjectId ? await tx.subject.findFirst({ where: { schoolId, id: subjectId }, select: { id: true, name: true } }) : null;
      const syl = subjectId
        ? await tx.syllabus.findFirst({
            where: { schoolId, classId: s.classId, subjectId },
            include: { chapters: { orderBy: { position: "asc" }, include: { topics: { orderBy: { position: "asc" } } } } },
          })
        : null;
      const topicIds = syl?.chapters.flatMap((ch) => ch.topics.map((t) => t.id)) ?? [];
      const marks = topicIds.length
        ? await tx.lessonTopic.findMany({
            where: { schoolId, sectionId: s.id, topicId: { in: topicIds }, ...(existing ? { logId: { not: existing.id } } : {}) },
            select: { topicId: true, finished: true, log: { select: { date: true } } },
          })
        : [];
      const finishedOn = new Map<string, string>();
      const taughtOn = new Map<string, string>();
      for (const m of marks) {
        const d = isoDay(m.log.date)!;
        if (m.finished && (!finishedOn.has(m.topicId) || d < finishedOn.get(m.topicId)!)) finishedOn.set(m.topicId, d);
        if (!taughtOn.has(m.topicId) || d > taughtOn.get(m.topicId)!) taughtOn.set(m.topicId, d);
      }
      const chapters = (syl?.chapters ?? []).map((ch) => ({
        id: ch.id,
        unit: ch.unit,
        title: ch.title,
        topics: ch.topics.map((t) => ({ id: t.id, title: t.title, finishedOn: finishedOn.get(t.id) ?? null, taughtOn: taughtOn.get(t.id) ?? null })),
      }));
      const unfinished = chapters.flatMap((ch) => ch.topics).filter((t) => !t.finishedOn);
      // started but not finished first, then the next ones in order
      const next = [...unfinished.filter((t) => t.taughtOn), ...unfinished.filter((t) => !t.taughtOn)].slice(0, 2).map((t) => t.id);
      return {
        section: { id: s.id, label: s.label },
        subject,
        date: q.date,
        periodNo: q.periodNo ?? null,
        chapters,
        next,
        log: existing ? await this.lessonView(tx, c, existing) : null,
        canLog,
      };
    });
  }

  /** Write a period's log (replacing the one there), or an extra class's when there is no period. */
  save(c: SchoolCtx, input: Lesson, id?: string): Promise<LessonView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const s = await this.writable(tx, c, cal, input.sectionId, input.subjectId);
      this.checkDay(cal, s, input.date);
      const existing = id
        ? await tx.lessonLog.findFirst({ where: { id: UUID.test(id) ? id : undefined, schoolId } })
        : input.periodNo
          ? await tx.lessonLog.findFirst({ where: { schoolId, sectionId: s.id, date: dayDate(input.date)!, periodNo: input.periodNo } })
          : null;
      if (id && !existing) throw Errors.notFound("Lesson");
      if (existing && id && (existing.sectionId !== s.id || isoDay(existing.date) !== input.date || existing.periodNo !== input.periodNo))
        throw Errors.validation("A lesson's class, day and period can't be changed. Remove it and log it again.");
      if (existing && existing.membershipId !== c.who.membershipId && !this.allSections(c))
        throw Errors.conflict("LOGGED_BY_ANOTHER", `${existing.teacherName} has already logged this period.`);

      // topics must come from this class's syllabus for the subject
      const topicIds = [...new Set(input.topics.map((t) => t.topicId))];
      if (topicIds.length) {
        if (!input.subjectId) throw Errors.validation("Pick the subject the topics belong to.");
        const n = await tx.syllabusTopic.count({
          where: { schoolId, id: { in: topicIds }, chapter: { syllabus: { classId: s.classId, subjectId: input.subjectId } } },
        });
        if (n !== topicIds.length) throw Errors.notFound("Topic");
      }
      const name = await this.myName(tx, c);
      const data = { subjectId: input.subjectId, notes: input.notes };
      const log = existing
        ? await tx.lessonLog.update({ where: { id: existing.id }, data })
        : await tx.lessonLog.create({
            data: {
              schoolId,
              sectionId: s.id,
              date: dayDate(input.date)!,
              periodNo: input.periodNo,
              membershipId: c.who.membershipId,
              teacherName: name,
              ...data,
            },
          });
      await tx.lessonTopic.deleteMany({ where: { schoolId, logId: log.id } });
      if (input.topics.length) {
        const seen = new Set<string>();
        await tx.lessonTopic.createMany({
          data: input.topics
            .filter((t) => !seen.has(t.topicId) && !!seen.add(t.topicId))
            .map((t) => ({ schoolId, logId: log.id, sectionId: s.id, topicId: t.topicId, finished: t.finished })),
        });
      }

      // the lesson's homework: one per lesson
      const hw = await tx.homework.findFirst({ where: { schoolId, logId: log.id } });
      let tell: string | null = null;
      if (input.homework) {
        const saved = await this.writeHomework(tx, c, cal, hw, { ...input.homework, sectionId: s.id, subjectId: input.subjectId }, s, name, log.id, input.date);
        if (!hw) tell = saved.id;
      } else if (hw) {
        await tx.homework.delete({ where: { id: hw.id } });
      }
      const view = await this.lessonView(tx, c, (await this.loadLogs(tx, { id: log.id, schoolId }))[0]!);
      const told = tell && input.date === cal.today ? await this.tellFamilies(tx, schoolId, tell) : [];
      return { view, told };
    }).then(async ({ view, told }) => {
      await this.queue(c.who.schoolId, told);
      return view;
    });
  }

  removeLesson(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    if (!UUID.test(id)) throw Errors.notFound("Lesson");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const l = await tx.lessonLog.findFirst({
        where: { id, schoolId },
        include: { section: { select: { name: true, class: { select: { name: true } } } }, subject: true },
      });
      if (!l) throw Errors.notFound("Lesson");
      if (l.membershipId !== c.who.membershipId && !this.allSections(c)) throw Errors.forbidden("remove another teacher's log");
      // homework set in the lesson stays, as homework on its own
      await tx.homework.updateMany({ where: { schoolId, logId: id }, data: { logId: null } });
      await tx.lessonLog.delete({ where: { id } });
      await auditBy(tx, c, {
        action: "lesson.delete",
        entity: "lesson_log",
        entityId: id,
        subject: `${sectionLabel(l.section.class.name, l.section.name)} ${l.subject?.name ?? ""}`.trim(),
        before: { date: isoDay(l.date), period: l.periodNo, teacher: l.teacherName },
      });
      return { ok: true as const };
    });
  }

  // -------------------------------------------------------------------------
  // Homework
  // -------------------------------------------------------------------------

  /** After commit: hand the homework messages to the worker (app inbox and push only, never SMS). */
  private async queue(schoolId: string, ids: string[]) {
    if (ids.length) await this.notify.queue({ schoolId, notificationIds: ids, kind: "notice" });
  }

  private async writeHomework(
    tx: Tx,
    c: SchoolCtx,
    cal: SchoolCalendar,
    existing: { id: string; membershipId: string | null } | null,
    input: HomeworkIn & { sectionId: string; subjectId: string | null },
    s: Section,
    name: string,
    logId: string | null,
    setOn: string,
  ) {
    const schoolId = c.who.schoolId;
    if (input.dueOn && input.dueOn < setOn) throw Errors.validation("The due date can't be before the day it is set.");
    if (input.dueOn && input.dueOn > cal.endsOn) throw Errors.validation(`Set a due date within ${cal.session.name}.`);
    const kept = existing ? await tx.homeworkAttachment.findMany({ where: { schoolId, homeworkId: existing.id }, select: { fileId: true } }) : [];
    const fileIds: string[] = [];
    for (const a of input.attachments) {
      if ("fileId" in a) {
        if (!kept.some((k) => k.fileId === a.fileId)) throw Errors.notFound("File");
        fileIds.push(a.fileId);
      } else {
        const f = await this.files.confirmUpload(tx, schoolId, { purpose: "homework-attachment", ...a, uploadedBy: c.who.userId });
        fileIds.push(f.id);
      }
    }
    const data = { title: input.title, details: input.details, dueOn: dayDate(input.dueOn), subjectId: input.subjectId };
    const row = existing
      ? await tx.homework.update({ where: { id: existing.id }, data })
      : await tx.homework.create({
          data: { schoolId, sectionId: s.id, logId, setOn: dayDate(setOn)!, membershipId: c.who.membershipId, setByName: name, ...data },
        });
    await tx.homeworkAttachment.deleteMany({ where: { schoolId, homeworkId: row.id } });
    const unique = [...new Set(fileIds)];
    if (unique.length) await tx.homeworkAttachment.createMany({ data: unique.map((fileId, position) => ({ schoolId, homeworkId: row.id, fileId, position })) });
    return row;
  }

  /** Homework set today goes to the section's students (with the app) and parents, in the Homework category. */
  private async tellFamilies(tx: Tx, schoolId: string, homeworkId: string): Promise<string[]> {
    const h = await tx.homework.findFirstOrThrow({ where: { id: homeworkId, schoolId }, include: homeworkInclude });
    const enrolments = await tx.enrolment.findMany({
      where: { schoolId, sectionId: h.sectionId, status: { not: "left" }, student: { status: "active" } },
      select: { student: { select: { id: true, name: true, admissionNo: true, guardians: { select: { userId: true } } } } },
    });
    const logins = await tx.studentLogin.findMany({
      where: { schoolId, admissionNo: { in: enrolments.map((e) => e.student.admissionNo) } },
      select: { admissionNo: true, userId: true },
    });
    const userOf = new Map(logins.map((l) => [l.admissionNo, l.userId]));
    const people = new Map<string, string>();
    for (const e of enrolments) {
      for (const g of e.student.guardians) if (!people.has(g.userId)) people.set(g.userId, e.student.id);
      const u = userOf.get(e.student.admissionNo);
      if (u) people.set(u, e.student.id);
    }
    const working = new Set(
      (
        await tx.membership.findMany({
          where: { schoolId, userId: { in: [...people.keys()] }, status: "active", user: { active: true } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    const due = isoDay(h.dueOn);
    const what = h.subject ? `${h.subject.name} homework` : "Homework";
    const ids = await this.notify.inbox(
      tx,
      schoolId,
      [...people.entries()]
        .filter(([u]) => working.has(u))
        .map(([userId, studentId]) => ({
          userId,
          category: "homework",
          title: `${what} for ${sectionLabel(h.section.class.name, h.section.name)}`,
          body: `${h.title}${due ? `. Due ${shortDay(due)}.` : "."}`,
          data: { homeworkId: h.id, studentId },
        })),
    );
    return ids;
  }

  list(c: SchoolCtx, q: { sectionId?: string; from?: string; to?: string }): Promise<HomeworkList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const from = q.from ?? addDays(cal.today, -14);
      const to = q.to ?? cal.endsOn;
      let sectionIds: string[] | null = null;
      if (!this.allSections(c) && !can(c.who, "homework.monitor")) {
        const mine = await teachingOf(tx, schoolId, cal.session.id, c.who.membershipId);
        sectionIds = [...new Set(mine.map((t) => t.sectionId))];
      }
      if (q.sectionId) {
        await this.section(tx, schoolId, cal.session.id, q.sectionId);
        if (sectionIds && !sectionIds.includes(q.sectionId)) throw Errors.notFound("Section");
        sectionIds = [q.sectionId];
      }
      const rows = await tx.homework.findMany({
        where: {
          schoolId,
          setOn: { gte: dayDate(from)!, lte: dayDate(to)! },
          section: { class: { sessionId: cal.session.id } },
          ...(sectionIds ? { sectionId: { in: sectionIds } } : {}),
        },
        include: homeworkInclude,
        orderBy: [{ setOn: "desc" }, { createdAt: "desc" }],
        take: 300,
      });
      return { items: await Promise.all(rows.map((h) => this.homeworkView(tx, c, h))) };
    });
  }

  create(c: SchoolCtx, input: HomeworkFull): Promise<HomeworkView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const s = await this.writable(tx, c, cal, input.sectionId, input.subjectId);
      const st = cal.state(s.classId, cal.today);
      if (st.state === "outside") throw Errors.validation(st.reason ?? "Outside the academic year.");
      const name = await this.myName(tx, c);
      const row = await this.writeHomework(tx, c, cal, null, input, s, name, null, cal.today);
      const told = await this.tellFamilies(tx, schoolId, row.id);
      await auditBy(tx, c, {
        action: "homework.create",
        entity: "homework",
        entityId: row.id,
        subject: `${s.label}: ${input.title}`,
        after: { due: input.dueOn },
      });
      const full = await tx.homework.findFirstOrThrow({ where: { id: row.id, schoolId }, include: homeworkInclude });
      return { view: await this.homeworkView(tx, c, full), told };
    }).then(async ({ view, told }) => {
      await this.queue(c.who.schoolId, told);
      return view;
    });
  }

  private async ownHomework(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Homework");
    const h = await tx.homework.findFirst({ where: { id, schoolId: c.who.schoolId }, include: homeworkInclude });
    if (!h) throw Errors.notFound("Homework");
    if (h.membershipId !== c.who.membershipId && !this.allSections(c)) throw Errors.forbidden("change another teacher's homework");
    return h;
  }

  update(c: SchoolCtx, id: string, input: HomeworkFull): Promise<HomeworkView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const h = await this.ownHomework(tx, c, id);
      if (input.sectionId !== h.sectionId) throw Errors.validation("Homework can't move to another section. Set it there instead.");
      const s = await this.writable(tx, c, cal, h.sectionId, input.subjectId);
      await this.writeHomework(tx, c, cal, h, input, s, h.setByName, h.logId, isoDay(h.setOn)!);
      const full = await tx.homework.findFirstOrThrow({ where: { id, schoolId }, include: homeworkInclude });
      return this.homeworkView(tx, c, full);
    });
  }

  remove(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    return this.run(c, async (tx) => {
      const h = await this.ownHomework(tx, c, id);
      await tx.homework.delete({ where: { id } });
      await auditBy(tx, c, {
        action: "homework.delete",
        entity: "homework",
        entityId: id,
        subject: `${sectionLabel(h.section.class.name, h.section.name)}: ${h.title}`,
        before: { set: isoDay(h.setOn), due: isoDay(h.dueOn), by: h.setByName },
      });
      return { ok: true as const };
    });
  }

  // -------------------------------------------------------------------------
  // Families
  // -------------------------------------------------------------------------

  mine(c: SchoolCtx, studentId?: string): Promise<MyHomework> {
    if (!c.who.modules.includes("homework")) throw Errors.moduleOff("Homework");
    // staff have no child here: "not found" whatever id they send
    if (c.who.audience === "staff") throw Errors.notFound("Student");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const child = await myStudent(tx, c, cal.session.id, studentId);
      const student = { id: child.id, name: child.name, section: child.section?.label ?? null };
      if (!child.section) return { student, today: cal.today, items: [], taught: [] };
      const sectionId = child.section.id;
      const twoWeeks = addDays(cal.today, -14);
      const rows = await tx.homework.findMany({
        where: { schoolId, sectionId, OR: [{ setOn: { gte: dayDate(twoWeeks)! } }, { dueOn: { gte: dayDate(cal.today)! } }] },
        include: homeworkInclude,
        orderBy: [{ setOn: "desc" }, { createdAt: "desc" }],
        take: 60,
      });
      // what was taught on the last few school days
      const days = teachingDays(cal, child.section.classId, addDays(cal.today, -21), cal.today).slice(-5);
      const logs = days.length
        ? await tx.lessonLog.findMany({
            where: { schoolId, sectionId, date: { in: days.map((d) => dayDate(d)!) }, topics: { some: {} } },
            include: {
              subject: { select: { name: true } },
              topics: { include: { topic: { select: { title: true, position: true, chapter: { select: { position: true } } } } } },
            },
            orderBy: [{ date: "desc" }, { periodNo: "asc" }],
          })
        : [];
      const byDay = new Map<string, MyHomework["taught"][number]["lessons"]>();
      for (const l of logs) {
        const d = isoDay(l.date)!;
        const topics = [...l.topics].sort((a, b) => a.topic.chapter.position - b.topic.chapter.position || a.topic.position - b.topic.position);
        byDay.set(d, [...(byDay.get(d) ?? []), { subject: l.subject?.name ?? null, topics: topics.map((t) => t.topic.title) }]);
      }
      return {
        student,
        today: cal.today,
        items: await Promise.all(rows.map((h) => this.homeworkView(tx, c, h))),
        taught: [...byDay.entries()].map(([date, lessons]) => ({ date, lessons })),
      };
    });
  }
}
