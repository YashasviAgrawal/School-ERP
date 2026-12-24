import { Inject, Injectable } from "@nestjs/common";
import {
  type ClassTestBody,
  type ClassTestList,
  type ClassTestPatch,
  type ClassTestQuery,
  type ClassTestView,
  type MarkFlag,
  type TestSettings,
  type TestTargets,
  TestResults,
  fmtMarks,
  sectionLabel,
  sheetStats,
  todayIn,
} from "@erp/contracts";
import type { Prisma } from "@erp/db";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { shortDay } from "../attendance/attendance.service";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { NotifyService } from "../notify/notify.service";
import { type Teaching, teaches, teachingOf } from "../syllabus/teaching";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";
import { familiesOf } from "./families";

/** A class's school days from one day to another (today counts; holidays, days off and days outside the year don't). */
function schoolDaysOf(cal: SchoolCalendar, classId: string, from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const { state } = cal.state(classId, d);
    if (state === "open" || state === "future") out.push(d);
  }
  return out;
}

type Out<T extends z.ZodType> = z.output<T>;

const RESULTS_WORDS: Record<TestResults, string> = {
  teacher: "the teacher releases a class test's marks once every mark is in",
  checked: "a class test's marks go out when the class teacher or principal checks them",
  office: "the office releases a class test's marks after the teacher submits them",
};

const include = {
  subject: { select: { id: true, name: true } },
  section: { select: { id: true, name: true, class: { select: { id: true, name: true } } } },
  sheet: { select: { id: true, status: true, publishedAt: true, marks: { select: { value: true, flag: true } } } },
} satisfies Prisma.ClassTestInclude;
type TestRow = Prisma.ClassTestGetPayload<{ include: typeof include }>;

/**
 * Class tests (the design's "Test"): a teacher sets a test for a section
 * and a subject they teach (a class teacher for any subject of their
 * section; the admin and principal anywhere). Families see it coming up and
 * hear when it is set; its marks are a mark sheet entered like an exam
 * paper's, released by the teacher, the checker or the office as the school
 * chooses (ExamsService does the marks).
 */
@Injectable()
export class ClassTestsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private on(c: SchoolCtx) {
    if (!c.who.modules.includes("exams")) throw Errors.moduleOff("Exams and marks");
  }

  private async clock(tx: Tx, schoolId: string) {
    const session = await currentSession(tx, schoolId);
    const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, testResults: true } });
    return { session, today: todayIn(school.timezone), results: TestResults.safeParse(school.testResults).data ?? "teacher" };
  }

  /** Who sees every section's tests: whoever sets them anywhere, and the exam office and those who check or publish all marks. */
  private seesAll(c: SchoolCtx) {
    return (
      scopeOf(c.who, "tests.manage") === "all" ||
      can(c.who, "exams.manage") ||
      can(c.who, "marks.publish") ||
      scopeOf(c.who, "marks.verify") === "all" ||
      scopeOf(c.who, "marks.enter") === "all"
    );
  }

  private canManage(c: SchoolCtx, mine: Teaching[], sectionId: string, subjectId: string) {
    const scope = scopeOf(c.who, "tests.manage");
    return scope === "all" || (scope === "assigned" && teaches(mine, sectionId, subjectId));
  }

  /** The tests someone sees: everything, or the sections and subjects they teach and the tests they set. */
  private visible(c: SchoolCtx, all: boolean, mine: Teaching[]): Prisma.ClassTestWhereInput {
    if (all) return {};
    return {
      OR: [
        ...mine.map((t) => (t.subjectId ? { sectionId: t.sectionId, subjectId: t.subjectId } : { sectionId: t.sectionId })),
        { createdBy: c.who.membershipId },
      ],
    };
  }

  private async strengths(tx: Tx, schoolId: string, sessionId: string, sectionIds: string[]) {
    const rows = await tx.enrolment.groupBy({
      by: ["sectionId"],
      where: { schoolId, sessionId, sectionId: { in: sectionIds }, status: { not: "left" }, student: { status: "active" } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.sectionId, r._count._all]));
  }

  private view(c: SchoolCtx, mine: Teaching[], t: TestRow, strength: number): ClassTestView {
    const sheet = t.sheet!;
    const stats = sheetStats(sheet.marks.map((m) => ({ value: m.value, flag: m.flag as MarkFlag | null, max: t.maxMarks, pass: t.passMarks })));
    const published = sheet.status === "published";
    const manage = this.canManage(c, mine, t.sectionId, t.subjectId);
    return {
      id: t.id,
      name: t.name,
      date: isoDay(t.date)!,
      maxMarks: t.maxMarks,
      passMarks: t.passMarks,
      syllabus: t.syllabus,
      section: { id: t.section.id, label: sectionLabel(t.section.class.name, t.section.name) },
      subject: t.subject,
      setBy: t.createdByName,
      createdAt: t.createdAt.toISOString(),
      sheet: {
        id: sheet.id,
        status: sheet.status,
        entered: stats.entered,
        strength,
        publishedAt: sheet.publishedAt?.toISOString() ?? null,
        average: published ? stats.average : null,
        highest: published ? stats.highest : null,
      },
      can: { edit: manage, remove: manage && stats.entered === 0 && !published },
    };
  }

  private async load(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Test");
    const schoolId = c.who.schoolId;
    const { session } = await this.clock(tx, schoolId);
    const all = this.seesAll(c);
    const mine = all && scopeOf(c.who, "tests.manage") === "all" ? [] : await teachingOf(tx, schoolId, session.id, c.who.membershipId);
    const t = await tx.classTest.findFirst({ where: { AND: [{ id, schoolId }, this.visible(c, all, mine)] }, include });
    if (!t || !t.sheet) throw Errors.notFound("Test");
    const strength = (await this.strengths(tx, schoolId, t.sessionId, [t.sectionId])).get(t.sectionId) ?? 0;
    return { t, mine, view: this.view(c, mine, t, strength) };
  }

  /* --------------------------------------------------------------- read */

  list(c: SchoolCtx, q: Out<typeof ClassTestQuery>): Promise<ClassTestList> {
    this.on(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, today, results } = await this.clock(tx, schoolId);
      const all = this.seesAll(c);
      const mine = all && scopeOf(c.who, "tests.manage") === "all" ? [] : await teachingOf(tx, schoolId, session.id, c.who.membershipId);
      const day = dayDate(today)!;
      const base: Prisma.ClassTestWhereInput = { AND: [{ schoolId, sessionId: session.id }, this.visible(c, all, mine)] };
      const byStatus: Record<"upcoming" | "marks" | "published", Prisma.ClassTestWhereInput> = {
        upcoming: { date: { gt: day }, sheet: { status: { not: "published" } } },
        marks: { date: { lte: day }, sheet: { status: { not: "published" } } },
        published: { sheet: { status: "published" } },
      };
      const filters: Prisma.ClassTestWhereInput[] = [base];
      if (q.status !== "all") filters.push(byStatus[q.status]);
      if (q.sectionId) filters.push({ sectionId: q.sectionId });
      if (q.subjectId) filters.push({ subjectId: q.subjectId });
      if (q.q) filters.push({ OR: [{ name: { contains: q.q, mode: "insensitive" } }, { subject: { name: { contains: q.q, mode: "insensitive" } } }] });
      const skip = q.cursor ? Number(q.cursor) : 0;
      const [rows, upcoming, marks, published] = await Promise.all([
        tx.classTest.findMany({
          where: { AND: filters },
          include,
          // what's next first when looking ahead, the latest first otherwise
          orderBy: q.status === "upcoming" ? [{ date: "asc" }, { createdAt: "asc" }] : [{ date: "desc" }, { createdAt: "desc" }],
          skip,
          take: q.limit + 1,
        }),
        tx.classTest.count({ where: { AND: [base, byStatus.upcoming] } }),
        tx.classTest.count({ where: { AND: [base, byStatus.marks] } }),
        tx.classTest.count({ where: { AND: [base, byStatus.published] } }),
      ]);
      const page = rows.slice(0, q.limit);
      const strength = await this.strengths(tx, schoolId, session.id, [...new Set(page.map((t) => t.sectionId))]);
      return {
        today,
        items: page.filter((t) => t.sheet).map((t) => this.view(c, mine, t, strength.get(t.sectionId) ?? 0)),
        nextCursor: rows.length > q.limit ? String(skip + q.limit) : null,
        counts: { upcoming, marks, published },
        results,
        canSetting: can(c.who, "settings.manage") || can(c.who, "exams.manage"),
        canCreate: !!scopeOf(c.who, "tests.manage"),
      };
    });
  }

  get(c: SchoolCtx, id: string): Promise<ClassTestView> {
    this.on(c);
    return this.run(c, async (tx) => (await this.load(tx, c, id)).view);
  }

  /** The sections someone may set a test for this year, each with the subjects they may set one in. */
  targets(c: SchoolCtx): Promise<TestTargets> {
    this.on(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, today } = await this.clock(tx, schoolId);
      const scope = scopeOf(c.who, "tests.manage");
      if (!scope) return { today, sections: [] };
      const cal = await loadCalendar(tx, schoolId, session);
      const until = addDays(today, 41);
      const mine = scope === "all" ? [] : await teachingOf(tx, schoolId, session.id, c.who.membershipId);
      const sections = await tx.section.findMany({
        where: { schoolId, class: { sessionId: session.id }, ...(scope === "all" ? {} : { id: { in: [...new Set(mine.map((t) => t.sectionId))] } }) },
        orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
        select: { id: true, name: true, class: { select: { id: true, name: true, subjects: { select: { subject: { select: { id: true, name: true } } } } } } },
      });
      return {
        today,
        sections: sections
          .map((s) => ({
            id: s.id,
            label: sectionLabel(s.class.name, s.name),
            subjects: s.class.subjects
              .map((k) => k.subject)
              .filter((sub) => this.canManage(c, mine, s.id, sub.id))
              .sort((a, b) => a.name.localeCompare(b.name)),
            days: schoolDaysOf(cal, s.class.id, today, until),
          }))
          .filter((s) => s.subjects.length),
      };
    });
  }

  /* -------------------------------------------------------------- write */

  /** Tell the families of a section about a test coming up (set, or moved to another day). */
  private async tellFamilies(
    tx: Tx,
    schoolId: string,
    t: { id: string; name: string; date: string; maxMarks: number; syllabus: string | null },
    sectionId: string,
    subject: string,
    moved: boolean,
  ) {
    const people = await familiesOf(tx, schoolId, [sectionId]);
    return this.notify.inbox(
      tx,
      schoolId,
      [...people].map(([userId, studentId]) => ({
        userId,
        category: "exams",
        title: moved ? `${subject} ${t.name} moved to ${shortDay(t.date)}` : `${subject} test on ${shortDay(t.date)}`,
        body: t.syllabus ? `${t.name}, out of ${fmtMarks(t.maxMarks)}: ${t.syllabus}` : `${t.name}, out of ${fmtMarks(t.maxMarks)}.`,
        data: { testId: t.id, studentId },
      })),
    );
  }

  create(c: SchoolCtx, body: Out<typeof ClassTestBody>): Promise<ClassTestView> {
    this.on(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, today } = await this.clock(tx, schoolId);
      const section = await tx.section.findFirst({
        where: { id: body.sectionId, schoolId, class: { sessionId: session.id } },
        select: { id: true, name: true, classId: true, class: { select: { name: true } } },
      });
      if (!section) throw Errors.notFound("Section");
      const label = sectionLabel(section.class.name, section.name);
      const taught = await tx.classSubject.findFirst({
        where: { schoolId, classId: section.classId, subjectId: body.subjectId },
        select: { subject: { select: { id: true, name: true } } },
      });
      if (!taught) throw Errors.validation(`That subject isn't taught in ${section.class.name}.`, { fields: { subjectId: "Not a subject of this class." } });
      const subject = taught.subject;
      const mine = scopeOf(c.who, "tests.manage") === "all" ? [] : await teachingOf(tx, schoolId, session.id, c.who.membershipId);
      if (!this.canManage(c, mine, section.id, subject.id)) throw Errors.forbidden(`set a ${subject.name} test for ${label}`);
      const startsOn = isoDay(session.startsOn)!;
      const endsOn = isoDay(session.endsOn)!;
      if (body.date < startsOn || body.date > endsOn)
        throw Errors.validation(`Pick a day in ${session.name} (${shortDay(startsOn)} to ${shortDay(endsOn)}).`, { fields: { date: "Not in this year." } });
      if (await tx.classTest.findFirst({ where: { schoolId, sectionId: section.id, subjectId: subject.id, name: { equals: body.name, mode: "insensitive" } } }))
        throw Errors.conflict("TEST_EXISTS", `${label} ${subject.name} already has a test called ${body.name}. Give this one another name.`);
      const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
      const t = await tx.classTest.create({
        data: {
          schoolId,
          sessionId: session.id,
          sectionId: section.id,
          subjectId: subject.id,
          name: body.name,
          date: dayDate(body.date)!,
          maxMarks: body.maxMarks,
          passMarks: body.passMarks,
          syllabus: body.syllabus,
          createdBy: c.who.membershipId,
          createdByName: me.user.name,
        },
      });
      await tx.markSheet.create({ data: { schoolId, testId: t.id, sectionId: section.id } });
      await auditBy(tx, c, {
        action: "tests.create",
        entity: "class_test",
        entityId: t.id,
        subject: `${body.name} · ${label} ${subject.name}`,
        after: { date: body.date, maxMarks: body.maxMarks, passMarks: body.passMarks, syllabus: body.syllabus },
      });
      // families hear of a test still to come; one being written today or already written just gets its marks
      const ids =
        body.date > today
          ? await this.tellFamilies(
              tx,
              schoolId,
              { id: t.id, name: body.name, date: body.date, maxMarks: body.maxMarks, syllabus: body.syllabus },
              section.id,
              subject.name,
              false,
            )
          : [];
      return { view: (await this.load(tx, c, t.id)).view, ids };
    }).then(async ({ view, ids }) => {
      if (ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: ids, kind: "notice" });
      return view;
    });
  }

  update(c: SchoolCtx, id: string, body: Out<typeof ClassTestPatch>): Promise<ClassTestView> {
    this.on(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { t, view: before } = await this.load(tx, c, id);
      if (!before.can.edit) throw Errors.forbidden(`change ${before.section.label} ${before.subject.name}'s tests`);
      const { session, today } = await this.clock(tx, schoolId);
      const published = before.sheet.status === "published";
      if (published && (body.date !== before.date || body.maxMarks !== before.maxMarks || body.passMarks !== before.passMarks))
        throw Errors.conflict("RESULTS_OUT", "The marks are out, so the day and marks stay as they are. The name and what it covers can still change.");
      if (body.date < isoDay(session.startsOn)! || body.date > isoDay(session.endsOn)!)
        throw Errors.validation(`Pick a day in ${session.name}.`, { fields: { date: "Not in this year." } });
      if (before.sheet.entered > 0 && body.date > today && body.date !== before.date)
        throw Errors.validation("Marks are already in, so the test can't move to a day still to come.", { fields: { date: "Marks are already in." } });
      const highest = Math.max(0, ...t.sheet!.marks.map((m) => m.value ?? 0));
      if (body.maxMarks < highest)
        throw Errors.validation(`A student already has ${fmtMarks(highest)}, so the test can't be out of less than that.`, {
          fields: { maxMarks: "Less than a mark already in." },
        });
      if (
        body.name.toLowerCase() !== before.name.toLowerCase() &&
        (await tx.classTest.findFirst({
          where: { schoolId, sectionId: t.sectionId, subjectId: t.subjectId, name: { equals: body.name, mode: "insensitive" }, id: { not: t.id } },
        }))
      )
        throw Errors.conflict("TEST_EXISTS", `${before.section.label} ${before.subject.name} already has a test called ${body.name}.`);
      await tx.classTest.update({
        where: { id: t.id },
        data: { name: body.name, date: dayDate(body.date)!, maxMarks: body.maxMarks, passMarks: body.passMarks, syllabus: body.syllabus },
      });
      const was: Record<string, unknown> = {
        name: before.name,
        date: before.date,
        maxMarks: before.maxMarks,
        passMarks: before.passMarks,
        syllabus: before.syllabus,
      };
      const now: Record<string, unknown> = { name: body.name, date: body.date, maxMarks: body.maxMarks, passMarks: body.passMarks, syllabus: body.syllabus };
      const changed = Object.keys(now).filter((k) => was[k] !== now[k]);
      if (changed.length)
        await auditBy(tx, c, {
          action: "tests.update",
          entity: "class_test",
          entityId: t.id,
          subject: `${body.name} · ${before.section.label} ${before.subject.name}`,
          before: Object.fromEntries(changed.map((k) => [k, was[k]])),
          after: Object.fromEntries(changed.map((k) => [k, now[k]])),
        });
      // a test moved to another day still to come: families hear the new day
      const ids =
        body.date !== before.date && body.date > today && !published
          ? await this.tellFamilies(
              tx,
              schoolId,
              { id: t.id, name: body.name, date: body.date, maxMarks: body.maxMarks, syllabus: body.syllabus },
              t.sectionId,
              before.subject.name,
              true,
            )
          : [];
      return { view: (await this.load(tx, c, t.id)).view, ids };
    }).then(async ({ view, ids }) => {
      if (ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: ids, kind: "notice" });
      return view;
    });
  }

  remove(c: SchoolCtx, id: string): Promise<{ ok: true }> {
    this.on(c);
    return this.run(c, async (tx) => {
      const { t, view } = await this.load(tx, c, id);
      if (!view.can.edit) throw Errors.forbidden(`remove ${view.section.label} ${view.subject.name}'s tests`);
      if (view.sheet.status === "published") throw Errors.conflict("RESULTS_OUT", "The marks are out, so the test stays.");
      if (view.sheet.entered > 0)
        throw Errors.conflict(
          "MARKS_IN",
          view.sheet.entered === 1
            ? "1 student has a mark already. Clear the marks first to remove the test."
            : `${view.sheet.entered} students have a mark already. Clear the marks first to remove the test.`,
        );
      await tx.classTest.delete({ where: { id: t.id } });
      await auditBy(tx, c, {
        action: "tests.remove",
        entity: "class_test",
        entityId: t.id,
        subject: `${view.name} · ${view.section.label} ${view.subject.name}`,
        before: { date: view.date, maxMarks: view.maxMarks },
      });
      return { ok: true as const };
    });
  }

  saveSettings(c: SchoolCtx, body: Out<typeof TestSettings>): Promise<TestSettings> {
    this.on(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { results } = await this.clock(tx, schoolId);
      if (results !== body.results) {
        await tx.school.update({ where: { id: schoolId }, data: { testResults: body.results } });
        await auditBy(tx, c, {
          action: "tests.settings",
          entity: "school",
          entityId: schoolId,
          subject: "Class tests",
          before: { results: RESULTS_WORDS[results] },
          after: { results: RESULTS_WORDS[body.results] },
        });
      }
      return { results: body.results };
    });
  }
}
