import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  DIARY_KIND_LABEL,
  type DayPeriod,
  type DiarySettings,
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
  todayIn,
} from "@erp/contracts";
import type { z } from "zod";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { processor } from "../jobs/processors";
import { coversPeriod } from "../cover/cover.service";
import { NotifyService } from "../notify/notify.service";
import { listWorkbook } from "../people/excel";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";
import { myStudent } from "../timetable/family";
import { teaches, teachingDays, teachingOf } from "./teaching";

type Lesson = z.output<typeof SaveLesson>;
type HomeworkIn = z.output<typeof HomeworkInput>;
type HomeworkFull = z.output<typeof HomeworkBody>;
type Section = { id: string; classId: string; label: string };
type Extra = { seen: HomeworkView["seen"]; seenByMe: HomeworkView["seenByMe"] };
const NO_EXTRA: Extra = { seen: null, seenByMe: null };

/** Every minute: diary posts waiting for a school's digest time go out, one message per family and child. */
export const DIARY_DIGEST_JOB = "diary-digest";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
/** "18:05" in a time zone */
export const clockIn = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);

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
export class LessonsService implements OnModuleInit {
  private readonly log = new Logger("Diary");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly files: FilesService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    processor("platform", DIARY_DIGEST_JOB, () => this.sendDigests());
  }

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

  /**
   * The section, if this member may write its log or homework (in the subject, when given).
   * A period of a day (at) may also be logged by the colleague covering it that day.
   */
  private async writable(
    tx: Tx,
    c: SchoolCtx,
    cal: SchoolCalendar,
    sectionId: string,
    subjectId: string | null,
    at?: { date: string; periodNo?: number | null },
  ): Promise<Section> {
    const s = await this.section(tx, c.who.schoolId, cal.session.id, sectionId);
    if (subjectId) {
      if (!UUID.test(subjectId)) throw Errors.notFound("Subject");
      const taught = await tx.classSubject.findFirst({ where: { schoolId: c.who.schoolId, classId: s.classId, subjectId }, select: { id: true } });
      if (!taught) throw Errors.validation(`${s.label} doesn't study that subject this year.`);
    }
    if (this.allSections(c)) return s;
    const mine = await teachingOf(tx, c.who.schoolId, cal.session.id, c.who.membershipId);
    if (teaches(mine, s.id, subjectId)) return s;
    if (at?.periodNo && (await coversPeriod(tx, c.who.schoolId, c.who.membershipId, s.id, at.date, at.periodNo))) return s;
    throw Errors.notFound("Section");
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
      kind: HomeworkView["kind"];
      title: string;
      details: string | null;
      setOn: Date;
      dueOn: Date | null;
      setByName: string;
      logId: string | null;
      membershipId: string | null;
      toldAt: Date | null;
      section: { id: string; name: string; class: { name: string } };
      subject: { id: string; name: string } | null;
      attachments: { file: { id: string; name: string | null; purpose: string; contentType: string; size: number; createdAt: Date } }[];
    },
    extra: Extra = NO_EXTRA,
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
      kind: h.kind,
      told: !!h.toldAt,
      ...extra,
    };
  }

  /**
   * When the school asks parents to tap Seen: for staff, how many of each
   * section's families have; for a family, whether they have for this child.
   */
  private async diaryExtras(tx: Tx, c: SchoolCtx, rows: { id: string; sectionId: string }[], studentId?: string): Promise<Map<string, Extra>> {
    const schoolId = c.who.schoolId;
    const out = new Map<string, Extra>(rows.map((r) => [r.id, NO_EXTRA]));
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { diarySeen: true } });
    if (!school.diarySeen || !rows.length) return out;
    const ids = rows.map((r) => r.id);
    if (c.who.audience === "student") return out;
    if (c.who.audience !== "staff") {
      const mine = await tx.homeworkSeen.findMany({
        where: { schoolId, homeworkId: { in: ids }, userId: c.who.userId, ...(studentId ? { studentId } : {}) },
        select: { homeworkId: true },
      });
      const seen = new Set(mine.map((m) => m.homeworkId));
      for (const id of ids) out.set(id, { seen: null, seenByMe: seen.has(id) });
      return out;
    }
    const [pairs, sizes] = await Promise.all([
      tx.homeworkSeen.groupBy({ by: ["homeworkId", "studentId"], where: { schoolId, homeworkId: { in: ids } } }),
      tx.enrolment.groupBy({
        by: ["sectionId"],
        where: { schoolId, sectionId: { in: [...new Set(rows.map((r) => r.sectionId))] }, status: { not: "left" }, student: { status: "active" } },
        _count: { _all: true },
      }),
    ]);
    const families = new Map<string, number>();
    for (const p of pairs) families.set(p.homeworkId, (families.get(p.homeworkId) ?? 0) + 1);
    const of = new Map(sizes.map((g) => [g.sectionId, g._count._all]));
    for (const r of rows) out.set(r.id, { seen: { families: families.get(r.id) ?? 0, of: of.get(r.sectionId) ?? 0 }, seenByMe: null });
    return out;
  }

  private async views(tx: Tx, c: SchoolCtx, rows: Parameters<LessonsService["homeworkView"]>[2][], studentId?: string) {
    const extras = await this.diaryExtras(
      tx,
      c,
      rows.map((h) => ({ id: h.id, sectionId: h.section.id })),
      studentId,
    );
    return Promise.all(rows.map((h) => this.homeworkView(tx, c, h, extras.get(h.id))));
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
    // a teacher away that day: who takes each period (a teacher's own day includes what they cover)
    const covers = await tx.periodCover.findMany({
      where: { schoolId, date: dayDate(date)!, periodNo: { gt: 0 }, ...(opts.sectionId ? { sectionId: opts.sectionId } : {}) },
      select: { sectionId: true, periodNo: true, coverId: true, cover: { select: { user: { select: { name: true } } } } },
    });
    const coverOf = new Map(covers.map((x) => [`${x.sectionId}:${x.periodNo}`, x]));
    const covering = opts.membershipId ? covers.filter((x) => x.coverId === opts.membershipId) : [];
    const slots = await tx.timetableSlot.findMany({
      where: {
        schoolId,
        day,
        section: { class: { sessionId: cal.session.id } },
        ...(opts.membershipId ? { OR: [{ membershipId: opts.membershipId }, ...covering.map((x) => ({ sectionId: x.sectionId, periodNo: x.periodNo }))] } : {}),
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
      const cover = coverOf.get(`${s.sectionId}:${s.periodNo}`);
      const mayWrite =
        can(c.who, "homework.post") &&
        (this.allSections(c) ||
          cover?.coverId === c.who.membershipId ||
          (!cover && (s.membershipId === c.who.membershipId || (!!mine && teaches(mine, s.sectionId, s.subjectId)))));
      out.push({
        // who teaches it that day: the colleague covering, or the timetable's teacher
        membershipId: cover?.coverId ?? s.membershipId,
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
        cover: cover ? { teacher: cover.cover.user.name, mine: cover.coverId === c.who.membershipId } : null,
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
      // a period covered by a colleague is theirs to log
      const subjectPeriods = periods.filter((p) => p.subject && !(p.cover && !p.cover.mine));
      const teaches = await tx.teacherAssignment.findMany({
        where: {
          schoolId,
          membershipId: c.who.membershipId,
          OR: [{ kind: "subject_teacher", subjectId: { not: null } }, { kind: "class_teacher" }],
          section: { class: { sessionId: cal.session.id } },
        },
        include: { section: { include: { class: { select: { name: true } } } }, subject: { select: { id: true, name: true } } },
      });
      const label = (a: (typeof teaches)[number]) => sectionLabel(a.section.class.name, a.section.name);
      const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "en", { numeric: true });
      return {
        date: day,
        today: cal.today,
        closed,
        periods,
        extra: await Promise.all(extra.map((l) => this.lessonView(tx, c, l))),
        logged: subjectPeriods.filter((p) => p.log).length,
        toLog: day <= cal.today ? subjectPeriods.filter((p) => !p.log).length : 0,
        teaches: teaches
          .filter((a) => a.kind === "subject_teacher" && a.subject)
          .map((a) => ({ section: { id: a.section.id, label: label(a) }, subject: a.subject! }))
          .sort((a, b) => byLabel(a.section, b.section) || a.subject.name.localeCompare(b.subject.name)),
        classTeacherOf: teaches
          .filter((a) => a.kind === "class_teacher")
          .map((a) => ({ id: a.section.id, label: label(a) }))
          .sort(byLabel),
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
        const t = byTeacher.get(key) ?? {
          membershipId: p.membershipId,
          name: p.cover?.teacher ?? p.teacher ?? "No teacher set",
          periods: 0,
          logged: 0,
          missing: [],
        };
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
        await this.writable(tx, c, cal, s.id, subjectId, { date: q.date, periodNo: q.periodNo });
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
      const s = await this.writable(tx, c, cal, input.sectionId, input.subjectId, { date: input.date, periodNo: input.periodNo });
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
      const told = tell ? await this.afterPost(tx, schoolId, tell, input.date === cal.today) : [];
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
    // only homework is due; classwork and notes are about the day itself
    const data = {
      kind: input.kind,
      title: input.title,
      details: input.details,
      dueOn: input.kind === "homework" ? dayDate(input.dueOn) : null,
      subjectId: input.subjectId,
    };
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

  /**
   * The people told about a section's diary: each student's parents, and the
   * student when they have their own sign-in, with access here. One entry per
   * person in a section (a parent of twins in one section hears once).
   */
  private async familiesOf(tx: Tx, schoolId: string, sectionIds: string[]) {
    const enrolments = await tx.enrolment.findMany({
      where: { schoolId, sectionId: { in: sectionIds }, status: { not: "left" }, student: { status: "active" } },
      select: { sectionId: true, student: { select: { id: true, name: true, admissionNo: true, guardians: { select: { userId: true } } } } },
    });
    const logins = await tx.studentLogin.findMany({
      where: { schoolId, admissionNo: { in: enrolments.map((e) => e.student.admissionNo) } },
      select: { admissionNo: true, userId: true },
    });
    const userOf = new Map(logins.map((l) => [l.admissionNo, l.userId]));
    const out = new Map<string, Map<string, { id: string; name: string }>>();
    const everyone = new Set<string>();
    for (const e of enrolments) {
      const people = out.get(e.sectionId) ?? new Map<string, { id: string; name: string }>();
      const child = { id: e.student.id, name: e.student.name };
      for (const g of e.student.guardians) if (!people.has(g.userId)) people.set(g.userId, child);
      const u = userOf.get(e.student.admissionNo);
      if (u) people.set(u, child);
      out.set(e.sectionId, people);
      for (const p of people.keys()) everyone.add(p);
    }
    const working = new Set(
      (
        await tx.membership.findMany({
          where: { schoolId, userId: { in: [...everyone] }, status: "active", user: { active: true } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    for (const people of out.values()) for (const u of [...people.keys()]) if (!working.has(u)) people.delete(u);
    return out;
  }

  /** "Mathematics homework: Exercise 4.2 (due Fri, 18 Dec)", "Class teacher note: …" */
  private diaryLine(h: { kind: HomeworkView["kind"]; title: string; dueOn: Date | null; subject: { name: string } | null }) {
    const due = h.kind === "homework" ? isoDay(h.dueOn) : null;
    const s = h.subject?.name;
    // whole sentences, so each can be said in Hindi
    if (h.kind === "homework") {
      if (s) return due ? `${s} homework: ${h.title} (due ${shortDay(due)})` : `${s} homework: ${h.title}`;
      return due ? `Class teacher homework: ${h.title} (due ${shortDay(due)})` : `Class teacher homework: ${h.title}`;
    }
    if (h.kind === "classwork") return s ? `${s} classwork: ${h.title}` : `Class teacher classwork: ${h.title}`;
    return s ? `${s} note: ${h.title}` : `Class teacher note: ${h.title}`;
  }

  /** A post goes to families at once, in the Homework category (app inbox and push). */
  private async tellFamilies(tx: Tx, schoolId: string, homeworkId: string): Promise<string[]> {
    const h = await tx.homework.findFirstOrThrow({ where: { id: homeworkId, schoolId }, include: homeworkInclude });
    const people = (await this.familiesOf(tx, schoolId, [h.sectionId])).get(h.sectionId) ?? new Map();
    const due = h.kind === "homework" ? isoDay(h.dueOn) : null;
    const section = sectionLabel(h.section.class.name, h.section.name);
    const s = h.subject?.name;
    return this.notify.inbox(
      tx,
      schoolId,
      [...people.entries()].map(([userId, child]) => ({
        userId,
        category: "homework" as const,
        title:
          h.kind === "homework"
            ? s
              ? `${s} homework for ${section}`
              : `Homework for ${section}`
            : h.kind === "classwork"
              ? s
                ? `${s} classwork for ${section}`
                : `Classwork for ${section}`
              : s
                ? `${s} note for ${section}`
                : `Note for ${section}`,
        body: due ? `${h.title}. Due ${shortDay(due)}.` : `${h.title}.`,
        data: { homeworkId: h.id, studentId: child.id },
      })),
    );
  }

  /**
   * After a post is made: families hear at once when the school has no
   * digest time, otherwise in the day's digest. A post for a past day (from
   * a late daily log) isn't announced.
   */
  private async afterPost(tx: Tx, schoolId: string, homeworkId: string, today: boolean): Promise<string[]> {
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { diaryDigestAt: true } });
    if (today && school.diaryDigestAt) return [];
    await tx.homework.update({ where: { id: homeworkId }, data: { toldAt: new Date() } });
    return today ? this.tellFamilies(tx, schoolId, homeworkId) : [];
  }

  /** The sweep: schools with posts waiting whose digest time has come (or that tell at once). */
  async sendDigests(now = new Date()) {
    const due = await this.report.query<{ school_id: string; tz: string; at: string | null }>(
      `select distinct s.id as school_id, s.timezone as tz, s.diary_digest_at as at
         from homework h join schools s on s.id = h.school_id
        where h.told_at is null and s.status in ('trial', 'active')`,
    );
    let sent = 0;
    for (const r of due) {
      if (r.at && clockIn(r.tz, now) < r.at) continue;
      try {
        sent += await this.digestSchool(r.school_id);
      } catch (e) {
        this.log.error(`school ${r.school_id}: diary digest not sent: ${(e as Error).message}`);
      }
    }
    return { schools: due.length, sent };
  }

  /** One school's waiting posts: claimed once, then one message per family and child with everything posted. */
  async digestSchool(schoolId: string): Promise<number> {
    const ids = await this.db.school(schoolId, async (tx) => {
      const sc = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
      const today = todayIn(sc.timezone);
      const claimed = await tx.$queryRaw<{ id: string }[]>`
        update homework set told_at = now()
         where school_id = ${schoolId}::uuid and told_at is null and set_on <= ${today}::date
        returning id`;
      if (!claimed.length) return [];
      const posts = await tx.homework.findMany({
        where: { schoolId, id: { in: claimed.map((r) => r.id) } },
        include: homeworkInclude,
        orderBy: [{ setOn: "asc" }, { createdAt: "asc" }],
      });
      const families = await this.familiesOf(tx, schoolId, [...new Set(posts.map((p) => p.sectionId))]);
      const messages = [];
      for (const [sectionId, people] of families) {
        const mine = posts.filter((p) => p.sectionId === sectionId);
        if (!mine.length) continue;
        const lines = mine.map((p) => this.diaryLine(p));
        const body = lines.length > 3 ? `${lines.slice(0, 3).join(" · ")} · and ${lines.length - 3} more` : lines.join(" · ");
        const allToday = mine.every((p) => isoDay(p.setOn) === today);
        for (const [userId, child] of people) {
          messages.push({
            userId,
            category: "homework" as const,
            title: allToday ? `Today's diary for ${firstName(child.name)}` : `Diary for ${firstName(child.name)}`,
            body,
            data: { studentId: child.id, kind: "diary", date: today },
          });
        }
      }
      return messages.length ? this.notify.inbox(tx, schoolId, messages) : [];
    });
    await this.queue(schoolId, ids);
    if (ids.length) this.log.log(`school ${schoolId}: diary digest to ${ids.length} famil${ids.length === 1 ? "y" : "ies"}`);
    return ids.length;
  }

  // -------------------------------------------------------------------------
  // Settings and Seen
  // -------------------------------------------------------------------------

  diarySettings(c: SchoolCtx): Promise<DiarySettings> {
    return this.run(c, async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { diaryDigestAt: true, diarySeen: true } });
      return { digestAt: s.diaryDigestAt, askSeen: s.diarySeen };
    });
  }

  setDiarySettings(c: SchoolCtx, input: DiarySettings): Promise<DiarySettings> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const was = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { diaryDigestAt: true, diarySeen: true } });
      const before = { digestAt: was.diaryDigestAt, askSeen: was.diarySeen };
      if (before.digestAt === input.digestAt && before.askSeen === input.askSeen) return before;
      await tx.school.update({ where: { id: schoolId }, data: { diaryDigestAt: input.digestAt, diarySeen: input.askSeen } });
      await auditBy(tx, c, { action: "diary.settings", entity: "school", entityId: schoolId, subject: "The diary", before, after: input });
      return input;
    });
  }

  /** A family taps Seen on a post for one of their children. */
  markSeen(c: SchoolCtx, homeworkId: string, studentId: string): Promise<{ seenAt: string }> {
    if (!c.who.modules.includes("homework")) throw Errors.moduleOff("Homework");
    // Seen is the parent's acknowledgement: not staff, and not the student's own login
    if (c.who.audience !== "parent") throw Errors.notFound("Student");
    if (!UUID.test(homeworkId)) throw Errors.notFound("Homework");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { diarySeen: true } });
      if (!school.diarySeen) throw Errors.validation("The school doesn't ask for Seen on the diary.");
      const cal = await loadCalendar(tx, schoolId);
      const child = await myStudent(tx, c, cal.session.id, studentId);
      const h = child.section ? await tx.homework.findFirst({ where: { id: homeworkId, schoolId, sectionId: child.section.id }, select: { id: true } }) : null;
      if (!h) throw Errors.notFound("Homework");
      const row = await tx.homeworkSeen.upsert({
        where: { schoolId_homeworkId_studentId_userId: { schoolId, homeworkId, studentId: child.id, userId: c.who.userId } },
        create: { schoolId, homeworkId, studentId: child.id, userId: c.who.userId },
        update: {},
      });
      return { seenAt: row.seenAt.toISOString() };
    });
  }

  list(c: SchoolCtx, q: { sectionId?: string; from?: string; to?: string }, take = 300): Promise<HomeworkList> {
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
        take,
      });
      return { items: await this.views(tx, c, rows) };
    });
  }

  /** The diary as Excel: the list's sections and days (up to 5,000 posts), newest first. */
  async export(c: SchoolCtx, q: { sectionId?: string; from?: string; to?: string }) {
    const list = await this.list(c, q, 5000);
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    const n = list.items.length;
    const section = q.sectionId ? list.items[0]?.section.label : undefined;
    const day = (d: string) =>
      new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
    const data = await listWorkbook({
      sheet: "Diary",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "Date", width: 12, type: "date" },
        { header: "Kind", width: 11 },
        { header: "Section", width: 9 },
        { header: "Subject", width: 18 },
        { header: "Title", width: 36 },
        { header: "Details", width: 50 },
        { header: "Due", width: 12, type: "date" },
        { header: "Posted by", width: 20 },
        { header: "Files", width: 7, type: "number" },
        { header: "Seen by families", width: 15 },
      ],
      rows: list.items.map((h) => [
        h.setOn,
        DIARY_KIND_LABEL[h.kind],
        h.section.label,
        h.subject?.name ?? "Whole section",
        h.title,
        h.details,
        h.dueOn,
        h.setBy,
        h.files.length || null,
        h.seen ? `${h.seen.families} of ${h.seen.of}` : null,
      ]),
      note: `${n} ${n === 1 ? "post" : "posts"}${section ? ` for ${section}` : ""}${q.from ? ` from ${day(q.from)}` : ""}${q.to ? ` to ${day(q.to)}` : ""}.`,
    });
    return { data, fileName: section ? `Diary ${section}.xlsx` : "Diary.xlsx" };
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
      const told = await this.afterPost(tx, schoolId, row.id, true);
      await auditBy(tx, c, {
        action: "homework.create",
        entity: "homework",
        entityId: row.id,
        subject: `${s.label}: ${input.title}`,
        after: { due: input.kind === "homework" ? input.dueOn : null, kind: input.kind },
      });
      const full = await tx.homework.findFirstOrThrow({ where: { id: row.id, schoolId }, include: homeworkInclude });
      return { view: (await this.views(tx, c, [full]))[0]!, told };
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
      return (await this.views(tx, c, [full]))[0]!;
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
        items: await this.views(tx, c, rows, child.id),
        taught: [...byDay.entries()].map(([date, lessons]) => ({ date, lessons })),
      };
    });
  }
}
