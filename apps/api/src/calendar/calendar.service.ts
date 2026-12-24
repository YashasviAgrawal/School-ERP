import { Inject, Injectable } from "@nestjs/common";
import {
  CALENDAR_KIND_LABEL,
  type CalendarItem,
  type CalendarKind,
  type CalendarView,
  type EventAudience,
  type MyCalendar,
  type RemovedEvent,
  type SavedEvent,
  CalendarEventBody,
  CalendarQuery,
  MyCalendarQuery,
  clock,
  dayRange,
  sectionLabel,
  toHhmm,
  toMinutes,
} from "@erp/contracts";
import type { z } from "zod";
import { shortDay } from "../attendance/attendance.service";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { familiesOf } from "../exams/families";
import { NotifyService } from "../notify/notify.service";
import { listWorkbook } from "../people/excel";
import { teachingOf } from "../syllabus/teaching";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";
import { myStudent } from "../timetable/family";

type Out<T extends z.ZodType> = z.output<T>;

/** What a stretch of the calendar shows: every class (null) or some, and whether staff-only events count. */
type Filter = { classIds: string[] | null; sectionIds: string[] | null; staff: boolean };

const KIND_ORDER: Record<CalendarKind, number> = { holiday: 0, ptm: 1, event: 2, exam: 3, test: 4 };

const overlaps = (a: string[], b: string[]) => a.some((x) => b.includes(x));

type EventRow = Awaited<ReturnType<Tx["calendarEvent"]["findFirstOrThrow"]>>;

/**
 * The academic calendar: one calendar per school and year, read from the
 * holidays, the school's events and parent-teacher meetings, the exam
 * papers of published date sheets and the class tests. The admin adds the
 * events; staff read the whole school (a teacher their own classes and the
 * school's events); a family reads their child's class.
 */
@Injectable()
export class CalendarService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /** Every class the school has had, in order, for the names under an item. */
  private async classNames(tx: Tx, schoolId: string) {
    const rows = await tx.schoolClass.findMany({ where: { schoolId }, orderBy: [{ position: "asc" }, { name: "asc" }], select: { id: true, name: true } });
    return { nameOf: new Map(rows.map((k) => [k.id, k.name])), order: new Map(rows.map((k, i) => [k.id, i])) };
  }

  private appliesTo(ids: string[], names: Awaited<ReturnType<CalendarService["classNames"]>>) {
    return [...ids]
      .sort((a, b) => (names.order.get(a) ?? 0) - (names.order.get(b) ?? 0))
      .map((id) => names.nameOf.get(id) ?? "")
      .filter(Boolean)
      .join(", ");
  }

  private eventItem(e: EventRow, names: Awaited<ReturnType<CalendarService["classNames"]>>, editable: boolean): CalendarItem {
    const audience = e.audience as EventAudience;
    return {
      key: `${e.kind}:${e.id}`,
      kind: e.kind as CalendarKind,
      id: e.id,
      title: e.title,
      startsOn: isoDay(e.startsOn)!,
      endsOn: isoDay(e.endsOn)!,
      startsAt: e.startMin === null ? null : toHhmm(e.startMin),
      endsAt: e.endMin === null ? null : toHhmm(e.endMin),
      place: e.place,
      details: e.details,
      audience,
      classIds: e.classIds,
      appliesTo: audience === "school" ? "Whole school" : audience === "staff" ? "Staff only" : this.appliesTo(e.classIds, names),
      by: e.createdByName,
      editable,
    };
  }

  /** Everything on the calendar between two days that a filter lets through, in day order. */
  private async items(
    tx: Tx,
    c: SchoolCtx,
    cal: SchoolCalendar,
    from: string,
    to: string,
    f: Filter,
    powers: { events: boolean; holidays: boolean },
  ): Promise<CalendarItem[]> {
    const schoolId = c.who.schoolId;
    const exams = c.who.modules.includes("exams");
    const lo = dayDate(from)!;
    const hi = dayDate(to)!;
    const sectionWhere = f.sectionIds ? { sectionId: { in: f.sectionIds } } : f.classIds ? { section: { classId: { in: f.classIds } } } : {};
    const [names, holidays, events, papers, tests] = await Promise.all([
      this.classNames(tx, schoolId),
      tx.holiday.findMany({ where: { schoolId, startsOn: { lte: hi }, endsOn: { gte: lo } }, orderBy: [{ startsOn: "asc" }, { title: "asc" }] }),
      tx.calendarEvent.findMany({ where: { schoolId, startsOn: { lte: hi }, endsOn: { gte: lo } }, orderBy: [{ startsOn: "asc" }, { startMin: "asc" }] }),
      exams
        ? tx.examPaper.findMany({
            where: { schoolId, date: { gte: lo, lte: hi }, exam: { datesheetSentAt: { not: null } }, ...(f.classIds ? { classId: { in: f.classIds } } : {}) },
            orderBy: [{ date: "asc" }, { startsAt: "asc" }],
            select: {
              date: true,
              startsAt: true,
              endsAt: true,
              classId: true,
              examId: true,
              exam: { select: { name: true } },
              subject: { select: { name: true } },
            },
          })
        : [],
      exams
        ? tx.classTest.findMany({
            where: { schoolId, date: { gte: lo, lte: hi }, ...sectionWhere },
            orderBy: [{ date: "asc" }, { createdAt: "asc" }],
            select: {
              id: true,
              name: true,
              date: true,
              syllabus: true,
              createdByName: true,
              section: { select: { name: true, classId: true, class: { select: { name: true } } } },
              subject: { select: { name: true } },
            },
          })
        : [],
    ]);

    const out: CalendarItem[] = [];
    for (const h of holidays) {
      if (h.classIds.length && f.classIds && !overlaps(h.classIds, f.classIds)) continue;
      out.push({
        key: `holiday:${h.id}`,
        kind: "holiday",
        id: h.id,
        title: h.title,
        startsOn: isoDay(h.startsOn)!,
        endsOn: isoDay(h.endsOn)!,
        startsAt: null,
        endsAt: null,
        place: null,
        details: null,
        audience: null,
        classIds: h.classIds,
        appliesTo: h.classIds.length ? this.appliesTo(h.classIds, names) : "Whole school",
        by: null,
        editable: powers.holidays && h.sessionId === cal.session.id,
      });
    }
    for (const e of events) {
      if (e.audience === "staff" && !f.staff) continue;
      if (e.audience === "classes" && f.classIds && !overlaps(e.classIds, f.classIds)) continue;
      out.push(this.eventItem(e, names, powers.events && e.sessionId === cal.session.id));
    }

    // an exam's papers on one day are one item: "Half-yearly: Mathematics" for one class, the papers by class for several
    const days = new Map<string, typeof papers>();
    for (const p of papers) {
      const k = `${p.examId}:${isoDay(p.date)}`;
      days.set(k, [...(days.get(k) ?? []), p]);
    }
    for (const [k, ps] of days) {
      const classIds = [...new Set(ps.map((p) => p.classId))].sort((a, b) => (names.order.get(a) ?? 0) - (names.order.get(b) ?? 0));
      const timed = ps.every((p) => p.startsAt);
      const starts = timed ? ps.map((p) => p.startsAt!).sort()[0]! : null;
      const ends =
        timed && ps.every((p) => p.endsAt)
          ? ps
              .map((p) => p.endsAt!)
              .sort()
              .reverse()[0]!
          : null;
      const one = classIds.length === 1;
      const subjects = (ids: string[]) => [...new Set(ps.filter((p) => ids.includes(p.classId)).map((p) => p.subject.name))].join(", ");
      out.push({
        key: `exam:${k}`,
        kind: "exam",
        id: ps[0]!.examId,
        title: one ? `${ps[0]!.exam.name}: ${subjects(classIds)}` : ps[0]!.exam.name,
        startsOn: isoDay(ps[0]!.date)!,
        endsOn: isoDay(ps[0]!.date)!,
        startsAt: starts,
        endsAt: ends,
        place: null,
        details: one ? null : classIds.map((id) => `${names.nameOf.get(id) ?? ""}: ${subjects([id])}`).join("\n"),
        audience: null,
        classIds,
        appliesTo: this.appliesTo(classIds, names),
        by: null,
        editable: false,
      });
    }
    for (const t of tests) {
      out.push({
        key: `test:${t.id}`,
        kind: "test",
        id: t.id,
        title: `${t.subject.name}: ${t.name}`,
        startsOn: isoDay(t.date)!,
        endsOn: isoDay(t.date)!,
        startsAt: null,
        endsAt: null,
        place: null,
        details: t.syllabus,
        audience: null,
        classIds: [t.section.classId],
        appliesTo: sectionLabel(t.section.class.name, t.section.name),
        by: t.createdByName,
        editable: false,
      });
    }
    return out.sort(
      (a, b) =>
        a.startsOn.localeCompare(b.startsOn) ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        (a.startsAt ?? "").localeCompare(b.startsAt ?? "") ||
        a.title.localeCompare(b.title),
    );
  }

  /** What may be changed here: events with calendar.manage, holidays with the timetable's own permission. */
  private powers(c: SchoolCtx) {
    return { events: can(c.who, "calendar.manage"), holidays: can(c.who, "timetable.manage") };
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  /** The calendar for staff: the whole school, one class, or a teacher's own classes. */
  /**
   * The academic year as Excel: every holiday, event, meeting, exam day and test,
   * for the school (or a teacher's own classes) or one class, in date order.
   */
  async export(c: SchoolCtx, q: { classId?: string }) {
    const cal = await this.run(c, (tx) => loadCalendar(tx, c.who.schoolId));
    const first = isoDay(cal.session.startsOn)!;
    const last = cal.endsOn;
    // the calendar is read a stretch at a time (its limit), and an entry across two stretches is kept once
    const seen = new Map<string, CalendarItem>();
    let view: CalendarView | null = null;
    for (let from = first; from <= last; from = addDays(from, 92)) {
      const to = addDays(from, 91) < last ? addDays(from, 91) : last;
      view = await this.view(c, { from, to, classId: q.classId });
      for (const i of view.items) if (!seen.has(i.key)) seen.set(i.key, i);
    }
    const items = [...seen.values()].sort(
      (a, b) => a.startsOn.localeCompare(b.startsOn) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.title.localeCompare(b.title),
    );
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    const className = q.classId ? view?.classes.find((k) => k.id === q.classId)?.name : undefined;
    const year = cal.session.name;
    const time = (i: CalendarItem) =>
      i.startsAt ? (i.endsAt ? `${clock(i.startsAt)} to ${clock(i.endsAt)}` : `From ${clock(i.startsAt)}`) : i.kind === "holiday" ? null : "All day";
    const whose = className ? className : view?.scope === "mine" ? "your classes and the school" : "the whole school";
    const data = await listWorkbook({
      sheet: "Academic calendar",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "From", width: 12, type: "date" },
        { header: "To", width: 12, type: "date" },
        { header: "Time", width: 20 },
        { header: "What", width: 22 },
        { header: "Title", width: 32 },
        { header: "For", width: 18 },
        { header: "Place", width: 18 },
        { header: "Details", width: 50 },
        { header: "Added by", width: 20 },
      ],
      rows: items.map((i) => [
        i.startsOn,
        i.endsOn,
        time(i),
        CALENDAR_KIND_LABEL[i.kind],
        i.title,
        i.appliesTo,
        i.place,
        i.details,
        i.kind === "event" || i.kind === "ptm" || i.kind === "test" ? i.by : null,
      ]),
      note: `${items.length} ${items.length === 1 ? "entry" : "entries"} in ${year} for ${whose}: holidays, events, parent-teacher meetings, exam days and class tests.`,
    });
    return { data, fileName: `Academic calendar ${year}${className ? ` ${className}` : ""}.xlsx` };
  }

  view(c: SchoolCtx, q: Out<typeof CalendarQuery>): Promise<CalendarView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const all = scopeOf(c.who, "calendar.view") === "all" || can(c.who, "calendar.manage");
      let mineSections: string[] | null = null;
      let mineClasses: string[] | null = null;
      if (!all) {
        const teaching = await teachingOf(tx, schoolId, cal.session.id, c.who.membershipId);
        mineSections = [...new Set(teaching.map((t) => t.sectionId))];
        const rows = await tx.section.findMany({ where: { schoolId, id: { in: mineSections } }, select: { classId: true } });
        mineClasses = [...new Set(rows.map((r) => r.classId))];
      }
      const classes = await tx.schoolClass.findMany({
        where: { schoolId, sessionId: cal.session.id, ...(mineClasses ? { id: { in: mineClasses } } : {}) },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      });
      if (q.classId && !classes.some((k) => k.id === q.classId)) throw Errors.notFound("Class");
      let filter: Filter = { classIds: mineClasses, sectionIds: mineSections, staff: true };
      if (q.classId) {
        const sections = await tx.section.findMany({ where: { schoolId, classId: q.classId }, select: { id: true } });
        const ids = sections.map((s) => s.id).filter((id) => !mineSections || mineSections.includes(id));
        filter = { classIds: [q.classId], sectionIds: ids, staff: false };
      }
      const powers = this.powers(c);
      return {
        from: q.from,
        to: q.to,
        today: cal.today,
        session: { id: cal.session.id, name: cal.session.name, startsOn: cal.startsOn, endsOn: cal.endsOn },
        scope: all ? "all" : "mine",
        classes,
        items: await this.items(tx, c, cal, q.from, q.to, filter, powers),
        can: powers,
      };
    });
  }

  /** A child's calendar: their class's holidays, exams and tests, and the school's events for families. */
  mine(c: SchoolCtx, q: Out<typeof MyCalendarQuery>): Promise<MyCalendar> {
    // staff have no child here: "not found" whatever id they send (their calendar is /calendar)
    if (c.who.audience === "staff") throw Errors.notFound("Student");
    return this.run(c, async (tx) => {
      const cal = await loadCalendar(tx, c.who.schoolId);
      const child = await myStudent(tx, c, cal.session.id, q.studentId);
      const filter: Filter = child.section
        ? { classIds: [child.section.classId], sectionIds: [child.section.id], staff: false }
        : { classIds: [], sectionIds: [], staff: false };
      return {
        from: q.from,
        to: q.to,
        today: cal.today,
        student: { id: child.id, name: child.name, section: child.section?.label ?? null },
        items: await this.items(tx, c, cal, q.from, q.to, filter, { events: false, holidays: false }),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Events and parent-teacher meetings
  // -------------------------------------------------------------------------

  private async check(tx: Tx, schoolId: string, cal: SchoolCalendar, body: Out<typeof CalendarEventBody>) {
    if (body.startsOn < cal.startsOn || body.endsOn > cal.endsOn)
      throw Errors.validation(`Pick days in ${cal.session.name} (${shortDay(cal.startsOn)} to ${shortDay(cal.endsOn)}).`, {
        fields: { startsOn: "Not in this year." },
      });
    const ids = body.audience === "classes" ? [...new Set(body.classIds)] : [];
    if (ids.length && (await tx.schoolClass.count({ where: { schoolId, sessionId: cal.session.id, id: { in: ids } } })) !== ids.length)
      throw Errors.notFound("Class");
    return ids;
  }

  private data(body: Out<typeof CalendarEventBody>, classIds: string[]) {
    return {
      kind: body.kind,
      title: body.title,
      startsOn: dayDate(body.startsOn)!,
      endsOn: dayDate(body.endsOn)!,
      startMin: body.startsAt ? toMinutes(body.startsAt) : null,
      endMin: body.startsAt && body.endsAt ? toMinutes(body.endsAt) : null,
      place: body.place,
      details: body.details,
      audience: body.audience,
      classIds,
    };
  }

  /** "9:00 am to 12:30 pm, at the school hall." */
  private when(item: CalendarItem) {
    // whole sentences, so each can be said in Hindi
    const from = item.startsAt ? clock(item.startsAt) : null;
    const to = item.endsAt ? clock(item.endsAt) : null;
    const at = item.place;
    if (from && to) return at ? `${from} to ${to}, at ${at}.` : `${from} to ${to}.`;
    if (from) return at ? `From ${from}, at ${at}.` : `From ${from}.`;
    return at ? `Place: ${at}.` : "";
  }

  /**
   * Tell the people an event is for: for the whole school, every family and
   * the staff; for some classes, their families and the teachers who teach
   * them; for staff, the staff. Whoever made the change isn't told.
   */
  private async tell(tx: Tx, c: SchoolCtx, cal: SchoolCalendar, item: CalendarItem, what: "new" | "moved" | "retimed" | "changed" | "off"): Promise<number> {
    const schoolId = c.who.schoolId;
    const people = new Map<string, string | null>();
    if (item.audience !== "staff") {
      const sections = await tx.section.findMany({
        where: { schoolId, class: { sessionId: cal.session.id }, ...(item.audience === "classes" ? { classId: { in: item.classIds } } : {}) },
        select: { id: true },
      });
      for (const [userId, studentId] of await familiesOf(
        tx,
        schoolId,
        sections.map((s) => s.id),
      ))
        people.set(userId, studentId);
    }
    if (item.audience !== "classes") {
      const staff = await tx.membership.findMany({
        where: { schoolId, status: "active", user: { active: true }, role: { audience: "staff" } },
        select: { userId: true },
      });
      for (const s of staff) if (!people.has(s.userId)) people.set(s.userId, null);
    } else {
      const teachers = await tx.teacherAssignment.findMany({
        where: { schoolId, section: { classId: { in: item.classIds } }, membership: { status: "active", user: { active: true } } },
        select: { membership: { select: { userId: true } } },
      });
      for (const t of teachers) if (!people.has(t.membership.userId)) people.set(t.membership.userId, null);
    }
    people.delete(c.who.userId);
    if (!people.size) return 0;
    const days = dayRange(item.startsOn, item.endsOn);
    const title =
      what === "new"
        ? `${item.title} on ${days}`
        : what === "moved"
          ? `${item.title} moved to ${days}`
          : what === "retimed"
            ? `${item.title} on ${days}: new time`
            : what === "changed"
              ? `${item.title} on ${days}: details changed`
              : `${item.title} on ${days} is called off`;
    const body = what === "off" ? "The school has called it off." : [this.when(item), item.details].filter(Boolean).join(" ") || "All day.";
    const ids = await this.notify.inbox(
      tx,
      schoolId,
      [...people].map(([userId, studentId]) => ({
        userId,
        category: "notice",
        title,
        body,
        data: { eventId: item.id, on: item.startsOn, ...(studentId ? { studentId } : {}) },
      })),
    );
    if (ids.length) await this.notify.queue({ schoolId, notificationIds: ids, kind: "notice" });
    return ids.length;
  }

  private async findEvent(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Event");
    const e = await tx.calendarEvent.findFirst({ where: { id, schoolId } });
    if (!e) throw Errors.notFound("Event");
    return e;
  }

  private auditFields(item: CalendarItem) {
    return {
      kind: item.kind,
      title: item.title,
      from: item.startsOn,
      to: item.endsOn,
      time: item.startsAt ? (item.endsAt ? `${clock(item.startsAt)} to ${clock(item.endsAt)}` : clock(item.startsAt)) : "all day",
      place: item.place,
      for: item.appliesTo,
    };
  }

  create(c: SchoolCtx, body: Out<typeof CalendarEventBody>): Promise<SavedEvent> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const classIds = await this.check(tx, schoolId, cal, body);
      const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
      const e = await tx.calendarEvent.create({
        data: { schoolId, sessionId: cal.session.id, ...this.data(body, classIds), createdBy: c.who.membershipId, createdByName: me.user.name },
      });
      const item = this.eventItem(e, await this.classNames(tx, schoolId), true);
      const told = body.notify && item.endsOn >= cal.today ? await this.tell(tx, c, cal, item, "new") : 0;
      await auditBy(tx, c, {
        action: "calendar.event.create",
        entity: "calendar_event",
        entityId: e.id,
        subject: e.title,
        after: { ...this.auditFields(item), told },
      });
      return { item, told };
    });
  }

  update(c: SchoolCtx, id: string, body: Out<typeof CalendarEventBody>): Promise<SavedEvent> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const old = await this.findEvent(tx, schoolId, id);
      if (old.sessionId !== cal.session.id) throw Errors.validation("This event is in an earlier year and can't be changed.");
      const names = await this.classNames(tx, schoolId);
      const before = this.eventItem(old, names, true);
      const classIds = await this.check(tx, schoolId, cal, body);
      const e = await tx.calendarEvent.update({ where: { id }, data: this.data(body, classIds) });
      const item = this.eventItem(e, names, true);
      const moved = before.startsOn !== item.startsOn || before.endsOn !== item.endsOn;
      const retimed = before.startsAt !== item.startsAt || before.endsAt !== item.endsAt;
      const what = moved ? "moved" : retimed ? "retimed" : "changed";
      const told = body.notify && item.endsOn >= cal.today ? await this.tell(tx, c, cal, item, what) : 0;
      const a = this.auditFields(before);
      const b = this.auditFields(item);
      // a move keeps both days, so the log can say from when to when
      const keys = (Object.keys(b) as (keyof typeof b)[]).filter(
        (k) => a[k] !== b[k] || ((k === "from" || k === "to") && (a.from !== b.from || a.to !== b.to)),
      );
      await auditBy(tx, c, {
        action: "calendar.event.update",
        entity: "calendar_event",
        entityId: id,
        subject: item.title,
        before: Object.fromEntries(keys.map((k) => [k, a[k]])),
        after: { ...Object.fromEntries(keys.map((k) => [k, b[k]])), kind: item.kind, told },
      });
      return { item, told };
    });
  }

  remove(c: SchoolCtx, id: string, notify: boolean): Promise<RemovedEvent> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const e = await this.findEvent(tx, schoolId, id);
      if (e.sessionId !== cal.session.id) throw Errors.validation("This event is in an earlier year and can't be removed.");
      const item = this.eventItem(e, await this.classNames(tx, schoolId), true);
      const told = notify && item.endsOn >= cal.today ? await this.tell(tx, c, cal, item, "off") : 0;
      await tx.calendarEvent.delete({ where: { id } });
      await auditBy(tx, c, {
        action: "calendar.event.remove",
        entity: "calendar_event",
        entityId: id,
        subject: e.title,
        before: this.auditFields(item),
        after: { told },
      });
      return { id, told };
    });
  }
}
