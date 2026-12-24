import { Inject, Injectable } from "@nestjs/common";
import {
  type AwayTeacher,
  type CoverDay,
  type CoverOption,
  type CoverSlot,
  type MarkAway,
  type RemovedAbsence,
  type SaveCovers,
  type SavedAbsence,
  IsoDate,
  REGISTER_PERIOD,
  clock,
  dayOfWeek,
  sectionLabel,
  toHhmm,
} from "@erp/contracts";
import { shortDay } from "../attendance/attendance.service";
import { can } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { type InboxItem, NotifyService } from "../notify/notify.service";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";

type Win = { start: number; end: number };
type Person = { id: string; userId: string; name: string };
/** A period (or, at period 0, the morning register) of a section on the day. */
type Slot = {
  sectionId: string;
  section: string;
  periodNo: number;
  subjectId: string | null;
  subject: string | null;
  label: string | null;
  /** the timetable's teacher */
  teacherId: string | null;
  time: Win | null;
};
type CoverRow = { absenceId: string; sectionId: string; periodNo: number; coverId: string };
type Absence = { id: string; membershipId: string; name: string; reason: string | null; by: string | null };

/** Everything about one school day that cover needs. */
type Day = {
  date: string;
  cal: SchoolCalendar;
  /** why nobody can be covered that day: a holiday, outside the year */
  closed: string | null;
  /** every active staff member, for names and to tell them */
  staff: Map<string, Person>;
  /** who can take a period: the staff who teach (a period, an assignment, or the teacher role) */
  teachers: Set<string>;
  /** the day's periods, in classes that are open that day */
  slots: Slot[];
  /** the registers of the day: a class teacher's sections that are open */
  registers: Map<string, Slot[]>;
  teachesSection: Map<string, Set<string>>;
  teachesSubject: Map<string, Set<string>>;
  absences: Absence[];
  covers: CoverRow[];
};

const overlaps = (a: Win, b: Win) => a.start < b.end && b.start < a.end;
const key = (x: { sectionId: string; periodNo: number }) => `${x.sectionId}:${x.periodNo}`;
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** "Period 3 in 6 A", "The 6 A register" */
export const slotName = (s: { section: string; periodNo: number }) =>
  s.periodNo === REGISTER_PERIOD ? `The ${s.section} register` : `Period ${s.periodNo} in ${s.section}`;

/**
 * Cover for an absent teacher (the design's "substitution: assigning a free
 * teacher for a day when one is absent"). The office marks a teacher away for
 * a school day; each of their periods, and their class's register, goes to a
 * colleague who is free then. Colleagues are ranked: those who teach that
 * section, then that subject, then anyone free, the lightest day first.
 */
@Injectable()
export class CoverService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
  ) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  // -------------------------------------------------------------------------
  // The day
  // -------------------------------------------------------------------------

  private async loadDay(tx: Tx, schoolId: string, date: string): Promise<Day> {
    const cal = await loadCalendar(tx, schoolId);
    const sessionId = cal.session.id;
    const on = dayDate(date)!;
    const [staff, week, assignments, absences, covers] = await Promise.all([
      tx.membership.findMany({
        where: { schoolId, status: "active", role: { audience: "staff" }, user: { active: true } },
        select: { id: true, userId: true, user: { select: { name: true } }, role: { select: { key: true } } },
      }),
      tx.timetableSlot.findMany({
        where: { schoolId, section: { class: { sessionId } } },
        select: {
          sectionId: true,
          day: true,
          periodNo: true,
          subjectId: true,
          membershipId: true,
          label: true,
          subject: { select: { name: true } },
          section: { select: { name: true, classId: true, class: { select: { name: true } } } },
        },
      }),
      tx.teacherAssignment.findMany({
        where: { schoolId, section: { class: { sessionId } } },
        select: {
          membershipId: true,
          sectionId: true,
          kind: true,
          subjectId: true,
          section: { select: { name: true, classId: true, class: { select: { name: true } } } },
        },
      }),
      tx.staffAbsence.findMany({
        where: { schoolId, date: on },
        orderBy: { createdAt: "asc" },
        select: { id: true, membershipId: true, reason: true, createdByName: true, membership: { select: { user: { select: { name: true } } } } },
      }),
      tx.periodCover.findMany({ where: { schoolId, date: on }, select: { absenceId: true, sectionId: true, periodNo: true, coverId: true } }),
    ]);

    const isOpen = (classId: string) => ["open", "future"].includes(cal.state(classId, date).state);
    const weekday = dayOfWeek(date);
    const slots: Slot[] = [];
    const teachesSection = new Map<string, Set<string>>();
    const teachesSubject = new Map<string, Set<string>>();
    const addTo = (m: Map<string, Set<string>>, who: string, what: string) => m.set(who, (m.get(who) ?? new Set()).add(what));
    const classIds = new Set<string>();
    for (const s of week) {
      classIds.add(s.section.classId);
      if (s.membershipId) {
        addTo(teachesSection, s.membershipId, s.sectionId);
        if (s.subjectId) addTo(teachesSubject, s.membershipId, s.subjectId);
      }
      if (s.day !== weekday || !isOpen(s.section.classId)) continue;
      const time = cal.wingOf(s.section.classId)?.times.get(s.periodNo) ?? null;
      if (!time) continue;
      slots.push({
        sectionId: s.sectionId,
        section: sectionLabel(s.section.class.name, s.section.name),
        periodNo: s.periodNo,
        subjectId: s.subjectId,
        subject: s.subject?.name ?? null,
        label: s.label,
        teacherId: s.membershipId,
        time,
      });
    }
    slots.sort((a, b) => a.time!.start - b.time!.start || a.section.localeCompare(b.section, "en", { numeric: true }));

    const registers = new Map<string, Slot[]>();
    for (const a of assignments) {
      classIds.add(a.section.classId);
      addTo(teachesSection, a.membershipId, a.sectionId);
      if (a.subjectId) addTo(teachesSubject, a.membershipId, a.subjectId);
      if (a.kind !== "class_teacher" || !isOpen(a.section.classId)) continue;
      const list = registers.get(a.membershipId) ?? [];
      list.push({
        sectionId: a.sectionId,
        section: sectionLabel(a.section.class.name, a.section.name),
        periodNo: REGISTER_PERIOD,
        subjectId: null,
        subject: null,
        label: null,
        teacherId: a.membershipId,
        time: null,
      });
      registers.set(a.membershipId, list);
    }

    let closed: string | null = null;
    if (date < cal.startsOn || date > cal.endsOn) closed = `Outside the ${cal.session.name} academic year`;
    else if (classIds.size && ![...classIds].some(isOpen)) closed = cal.state([...classIds][0]!, date).reason;

    return {
      date,
      cal,
      closed,
      staff: new Map(staff.map((m) => [m.id, { id: m.id, userId: m.userId, name: m.user.name }])),
      teachers: new Set(staff.filter((m) => teachesSection.has(m.id) || m.role.key === "teacher").map((m) => m.id)),
      slots,
      registers,
      teachesSection,
      teachesSubject,
      absences: absences.map((a) => ({ id: a.id, membershipId: a.membershipId, name: a.membership.user.name, reason: a.reason, by: a.createdByName })),
      covers,
    };
  }

  /** An absent teacher's day: their registers first, then their periods in time order. */
  private slotsOf(day: Day, membershipId: string): Slot[] {
    return [...(day.registers.get(membershipId) ?? []), ...day.slots.filter((s) => s.teacherId === membershipId)];
  }

  private slotAt(day: Day, x: { sectionId: string; periodNo: number }): Slot | null {
    if (x.periodNo === REGISTER_PERIOD) {
      for (const list of day.registers.values()) for (const s of list) if (s.sectionId === x.sectionId) return s;
      return null;
    }
    return day.slots.find((s) => s.sectionId === x.sectionId && s.periodNo === x.periodNo) ?? null;
  }

  private nameOf(day: Day, id: string) {
    return day.staff.get(id)?.name ?? "A former colleague";
  }

  /** Why a colleague can't take a slot: away, a period of their own, or another cover at the same time. Null when free. */
  private clash(day: Day, who: string, slot: Slot): string | null {
    const name = this.nameOf(day, who);
    if (!day.staff.has(who)) return `${name} is no longer on the staff.`;
    if (day.absences.some((a) => a.membershipId === who)) return `${name} is away that day.`;
    if (!slot.time) return null;
    const own = day.slots.find((s) => s.teacherId === who && overlaps(s.time!, slot.time!));
    if (own) return `${name} teaches ${own.section}${own.subject ? ` ${own.subject}` : ""} then.`;
    for (const c of day.covers) {
      if (c.coverId !== who || c.periodNo === REGISTER_PERIOD || key(c) === key(slot)) continue;
      const other = this.slotAt(day, c);
      if (other?.time && overlaps(other.time, slot.time)) return `${name} is covering ${other.section} then.`;
    }
    return null;
  }

  /** The periods a colleague already has that day, covers included. */
  private load(day: Day, who: string) {
    return day.slots.filter((s) => s.teacherId === who).length + day.covers.filter((c) => c.coverId === who && c.periodNo !== REGISTER_PERIOD).length;
  }

  /** Who could take a slot, best first: those who teach the section, then the subject, then anyone free; the lightest day first. */
  private options(day: Day, slot: Slot, awayId: string): (CoverOption & { rank: number })[] {
    const out: (CoverOption & { rank: number })[] = [];
    for (const id of day.teachers) {
      if (id === awayId || this.clash(day, id, slot)) continue;
      const rank = day.teachesSection.get(id)?.has(slot.sectionId) ? 0 : slot.subjectId && day.teachesSubject.get(id)?.has(slot.subjectId) ? 1 : 2;
      out.push({
        membershipId: id,
        name: this.nameOf(day, id),
        why: rank === 0 ? `Teaches ${slot.section}` : rank === 1 ? `Teaches ${slot.subject}` : null,
        load: this.load(day, id),
        rank,
      });
    }
    return out.sort((a, b) => a.rank - b.rank || a.load - b.load || byName(a, b));
  }

  private awayView(day: Day, a: Absence): AwayTeacher {
    const slots = this.slotsOf(day, a.membershipId).map((s): CoverSlot => {
      const row = day.covers.find((c) => c.absenceId === a.id && key(c) === key(s));
      const options = this.options(day, s, a.membershipId).map(({ rank: _r, ...o }) => o);
      if (row && !options.some((o) => o.membershipId === row.coverId))
        options.unshift({ membershipId: row.coverId, name: this.nameOf(day, row.coverId), why: null, load: this.load(day, row.coverId) });
      return {
        periodNo: s.periodNo,
        starts: s.time ? toHhmm(s.time.start) : null,
        ends: s.time ? toHhmm(s.time.end) : null,
        section: { id: s.sectionId, label: s.section },
        subject: s.subject,
        label: s.label,
        cover: row ? { membershipId: row.coverId, name: this.nameOf(day, row.coverId) } : null,
        problem: row ? this.clash(day, row.coverId, s) : null,
        options,
      };
    });
    return {
      id: a.id,
      teacher: { membershipId: a.membershipId, name: a.name },
      reason: a.reason,
      by: a.by,
      slots,
      covered: slots.filter((s) => s.cover && !s.problem).length,
      total: slots.length,
    };
  }

  private checkDate(date: string) {
    if (!IsoDate.safeParse(date).success) throw Errors.validation("Use a date like 2026-12-23.");
  }

  /** Cover can be arranged for today and the days to come, on a day the school is open. */
  private checkEditable(day: Day) {
    if (day.closed) throw Errors.validation(`No cover is needed on ${shortDay(day.date)}: ${day.closed}.`);
    if (day.date < day.cal.today) throw Errors.validation(`${shortDay(day.date)} has passed: its cover can't be changed now.`);
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  view(c: SchoolCtx, date?: string): Promise<CoverDay> {
    if (date) this.checkDate(date);
    return this.run(c, async (tx) => {
      const cal = await loadCalendar(tx, c.who.schoolId);
      const day = await this.loadDay(tx, c.who.schoolId, date ?? cal.today);
      const away = day.absences.map((a) => this.awayView(day, a)).sort((a, b) => byName(a.teacher, b.teacher));
      const awayIds = new Set(day.absences.map((a) => a.membershipId));
      const staff = [...day.teachers]
        .filter((id) => !awayIds.has(id))
        .map((id) => ({
          membershipId: id,
          name: this.nameOf(day, id),
          periods: day.slots.filter((s) => s.teacherId === id).length,
          classTeacherOf: day.registers.get(id)?.[0]?.section ?? null,
        }))
        .sort(byName);
      return {
        date: day.date,
        today: day.cal.today,
        closed: day.closed,
        canEdit: can(c.who, "timetable.substitute") && !day.closed && day.date >= day.cal.today,
        away,
        staff,
        totals: {
          away: away.length,
          slots: away.reduce((n, a) => n + a.total, 0),
          covered: away.reduce((n, a) => n + a.covered, 0),
        },
      };
    });
  }

  // -------------------------------------------------------------------------
  // Arranging cover
  // -------------------------------------------------------------------------

  markAway(c: SchoolCtx, body: MarkAway): Promise<SavedAbsence> {
    let queue: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const day = await this.loadDay(tx, schoolId, body.date);
      if (!day.teachers.has(body.membershipId)) throw Errors.notFound("Teacher");
      this.checkEditable(day);
      const name = this.nameOf(day, body.membershipId);
      if (day.absences.some((a) => a.membershipId === body.membershipId))
        throw Errors.conflict("ALREADY_AWAY", `${name} is already marked away on ${shortDay(day.date)}.`);
      const me = day.staff.get(c.who.membershipId)?.name ?? null;
      const row = await tx.staffAbsence.create({
        data: { schoolId, membershipId: body.membershipId, date: dayDate(day.date)!, reason: body.reason, createdByName: me },
      });
      const absence: Absence = { id: row.id, membershipId: body.membershipId, name, reason: body.reason, by: me };
      day.absences.push(absence);

      // what they were covering that day goes back to the office
      const dropped = day.covers.filter((x) => x.coverId === body.membershipId);
      if (dropped.length) {
        await tx.periodCover.deleteMany({ where: { schoolId, date: dayDate(day.date)!, coverId: body.membershipId } });
        day.covers = day.covers.filter((x) => x.coverId !== body.membershipId);
      }

      // the best free colleague for each of their periods (and for what they had been covering)
      const added: CoverRow[] = [];
      if (body.fill) {
        const todo: { absence: Absence; slot: Slot }[] = this.slotsOf(day, body.membershipId).map((slot) => ({ absence, slot }));
        for (const d of dropped) {
          const a = day.absences.find((x) => x.id === d.absenceId);
          const slot = this.slotAt(day, d);
          if (a && slot) todo.push({ absence: a, slot });
        }
        for (const { absence: a, slot } of todo) {
          const best = this.options(day, slot, a.membershipId)[0];
          if (!best) continue;
          const r = { absenceId: a.id, sectionId: slot.sectionId, periodNo: slot.periodNo, coverId: best.membershipId };
          day.covers.push(r);
          added.push(r);
        }
        if (added.length) await tx.periodCover.createMany({ data: added.map((r) => ({ schoolId, date: dayDate(day.date)!, ...r })) });
      }
      const away = this.awayView(day, absence);
      const items = body.tell ? this.taken(day, added) : [];
      queue = await this.notify.inbox(tx, schoolId, items);
      await auditBy(tx, c, {
        action: "timetable.cover.away",
        entity: "staff_absence",
        entityId: row.id,
        subject: `${name}, ${shortDay(day.date)}`,
        after: {
          reason: body.reason,
          covered: `${away.covered} of ${away.total}`,
          ...(dropped.length ? { released: dropped.length } : {}),
          told: items.length,
        },
      });
      return { away, told: items.length };
    }).then(async (r) => {
      if (queue.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queue, kind: "notice" });
      return r;
    });
  }

  saveCovers(c: SchoolCtx, id: string, body: SaveCovers): Promise<SavedAbsence> {
    if (!UUID.test(id)) throw Errors.notFound("Absence");
    let queue: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const found = await tx.staffAbsence.findFirst({ where: { id, schoolId }, select: { date: true } });
      if (!found) throw Errors.notFound("Absence");
      const day = await this.loadDay(tx, schoolId, found.date.toISOString().slice(0, 10));
      this.checkEditable(day);
      const absence = day.absences.find((a) => a.id === id)!;
      const mine = this.slotsOf(day, absence.membershipId);
      const before = day.covers.filter((x) => x.absenceId === id);
      day.covers = day.covers.filter((x) => x.absenceId !== id);

      const seen = new Set<string>();
      const after: CoverRow[] = [];
      for (const want of body.covers) {
        const slot = mine.find((s) => key(s) === key(want));
        if (!slot) {
          const section = await tx.section.findFirst({ where: { id: want.sectionId, schoolId }, select: { id: true } });
          if (!section) throw Errors.notFound("Section");
          throw Errors.validation(
            want.periodNo === REGISTER_PERIOD
              ? `${absence.name} doesn't mark that section's register.`
              : `That isn't one of ${absence.name}'s periods on ${shortDay(day.date)}.`,
          );
        }
        if (seen.has(key(slot))) throw Errors.validation(`${slotName(slot)} is listed twice.`);
        seen.add(key(slot));
        if (!want.coverId) continue;
        if (!day.teachers.has(want.coverId)) throw Errors.notFound("Teacher");
        if (want.coverId === absence.membershipId) throw Errors.validation(`${slotName(slot)}: ${absence.name} is the one away.`);
        const why = this.clash(day, want.coverId, slot);
        if (why) throw Errors.validation(`${slotName(slot)}: ${why}`);
        const r = { absenceId: id, sectionId: slot.sectionId, periodNo: slot.periodNo, coverId: want.coverId };
        day.covers.push(r);
        after.push(r);
      }

      const was = new Map(before.map((r) => [key(r), r.coverId]));
      const now = new Map(after.map((r) => [key(r), r.coverId]));
      const gone = before.filter((r) => now.get(key(r)) !== r.coverId);
      const fresh = after.filter((r) => was.get(key(r)) !== r.coverId);
      if (gone.length)
        await tx.periodCover.deleteMany({
          where: { schoolId, absenceId: id, OR: gone.map((r) => ({ sectionId: r.sectionId, periodNo: r.periodNo })) },
        });
      if (fresh.length) await tx.periodCover.createMany({ data: fresh.map((r) => ({ schoolId, date: dayDate(day.date)!, ...r })) });
      if (body.reason !== undefined && body.reason !== absence.reason) {
        await tx.staffAbsence.update({ where: { id }, data: { reason: body.reason } });
        absence.reason = body.reason;
      }

      const away = this.awayView(day, absence);
      const items = body.tell ? [...this.taken(day, fresh), ...this.released(day, gone, false)] : [];
      queue = await this.notify.inbox(tx, schoolId, items);
      await auditBy(tx, c, {
        action: "timetable.cover.update",
        entity: "staff_absence",
        entityId: id,
        subject: `${absence.name}, ${shortDay(day.date)}`,
        before: { covered: `${before.length} of ${away.total}` },
        after: {
          reason: absence.reason,
          covered: `${away.covered} of ${away.total}`,
          changed: fresh.length + gone.filter((r) => !now.has(key(r))).length,
          told: items.length,
        },
      });
      return { away, told: items.length };
    }).then(async (r) => {
      if (queue.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queue, kind: "notice" });
      return r;
    });
  }

  remove(c: SchoolCtx, id: string, tell: boolean): Promise<RemovedAbsence> {
    if (!UUID.test(id)) throw Errors.notFound("Absence");
    let queue: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const found = await tx.staffAbsence.findFirst({ where: { id, schoolId }, select: { date: true } });
      if (!found) throw Errors.notFound("Absence");
      const day = await this.loadDay(tx, schoolId, found.date.toISOString().slice(0, 10));
      if (day.date < day.cal.today) throw Errors.validation(`${shortDay(day.date)} has passed: its cover can't be changed now.`);
      const absence = day.absences.find((a) => a.id === id)!;
      const rows = day.covers.filter((x) => x.absenceId === id);
      await tx.staffAbsence.delete({ where: { id } });
      const items = tell ? this.released(day, rows, true) : [];
      queue = await this.notify.inbox(tx, schoolId, items);
      await auditBy(tx, c, {
        action: "timetable.cover.remove",
        entity: "staff_absence",
        entityId: id,
        subject: `${absence.name}, ${shortDay(day.date)}`,
        before: { reason: absence.reason, covered: rows.length },
        after: { told: items.length },
      });
      return { ok: true as const, told: items.length };
    }).then(async (r) => {
      if (queue.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queue, kind: "notice" });
      return r;
    });
  }

  // -------------------------------------------------------------------------
  // Telling colleagues
  // -------------------------------------------------------------------------

  /** Which day a message is about: today, tomorrow or another date. */
  private dayOf(day: Day): "today" | "tomorrow" | "later" {
    return day.date === day.cal.today ? "today" : day.date === addDays(day.cal.today, 1) ? "tomorrow" : "later";
  }

  /** "period 3, 9:30 am to 10:10 am, 6 A Mathematics" or "the 6 A register" */
  private words(s: Slot) {
    if (s.periodNo === REGISTER_PERIOD) return `the ${s.section} register`;
    const what = [s.section, s.subject ?? s.label].filter(Boolean).join(" ");
    return `period ${s.periodNo}, ${clock(toHhmm(s.time!.start))} to ${clock(toHhmm(s.time!.end))}, ${what}`;
  }

  /** "6 A Mathematics", "the 6 A register", "the 6 A register and 2 periods" */
  private headline(slots: Slot[]) {
    if (slots.length === 1) {
      const s = slots[0]!;
      return s.periodNo === REGISTER_PERIOD ? `the ${s.section} register` : [s.section, s.subject ?? s.label].filter(Boolean).join(" ");
    }
    const registers = slots.filter((s) => s.periodNo === REGISTER_PERIOD).length;
    const periods = slots.length - registers;
    return [
      registers === 1 ? `the ${slots.find((s) => s.periodNo === REGISTER_PERIOD)!.section} register` : registers ? `${registers} registers` : null,
      periods === 1 ? "1 period" : periods ? `${periods} periods` : null,
    ]
      .filter(Boolean)
      .join(" and ");
  }

  /** One message to each colleague per change, with what is theirs and for whom. */
  private grouped(day: Day, rows: CoverRow[]) {
    const out = new Map<string, { slot: Slot; away: string }[]>();
    for (const r of rows) {
      const slot = this.slotAt(day, r);
      const away = day.absences.find((a) => a.id === r.absenceId);
      if (!slot || !away || !day.staff.has(r.coverId)) continue;
      out.set(r.coverId, [...(out.get(r.coverId) ?? []), { slot, away: away.name }]);
    }
    for (const list of out.values()) list.sort((a, b) => a.slot.periodNo - b.slot.periodNo);
    return out;
  }

  private sentence(list: { slot: Slot; away: string }[]) {
    const byAway = new Map<string, Slot[]>();
    for (const x of list) byAway.set(x.away, [...(byAway.get(x.away) ?? []), x.slot]);
    return [...byAway].map(([away, slots]) => `For ${away}: ${slots.map((s) => this.words(s)).join("; ")}.`).join(" ");
  }

  /** New cover: what each colleague now takes. */
  private taken(day: Day, rows: CoverRow[]): InboxItem[] {
    const when = this.dayOf(day);
    return [...this.grouped(day, rows)].map(([who, list]) => {
      const what = this.headline(list.map((x) => x.slot));
      return {
        userId: day.staff.get(who)!.userId,
        category: "notice",
        urgent: when === "today",
        // whole sentences, so each can be said in Hindi
        title: when === "today" ? `Cover today: ${what}` : when === "tomorrow" ? `Cover tomorrow: ${what}` : `Cover on ${shortDay(day.date)}: ${what}`,
        body: this.sentence(list),
        data: { coverDate: day.date },
      };
    });
  }

  /** Cover taken away: what each colleague no longer takes (the absence called off, or given to someone else). */
  private released(day: Day, rows: CoverRow[], calledOff: boolean): InboxItem[] {
    const when = this.dayOf(day);
    return [...this.grouped(day, rows)].map(([who, list]) => {
      const headline = this.headline(list.map((x) => x.slot));
      const what = list.map((x) => this.words(x.slot)).join("; ");
      return {
        userId: day.staff.get(who)!.userId,
        category: "notice",
        title:
          when === "today"
            ? `No cover today: ${headline}`
            : when === "tomorrow"
              ? `No cover tomorrow: ${headline}`
              : `No cover on ${shortDay(day.date)}: ${headline}`,
        body: calledOff ? `${list[0]!.away} is in after all. No longer yours: ${what}.` : `No longer yours: ${what}.`,
        data: { coverDate: day.date },
      };
    });
  }
}

// ---------------------------------------------------------------------------
// For the register, the daily log and the timetable
// ---------------------------------------------------------------------------

/** The sections whose register a member marks on a day, covering for their class teacher. */
export async function registersCovered(tx: Tx, schoolId: string, membershipId: string, date: string): Promise<string[]> {
  const rows = await tx.periodCover.findMany({
    where: { schoolId, coverId: membershipId, date: dayDate(date)!, periodNo: REGISTER_PERIOD },
    select: { sectionId: true },
  });
  return rows.map((r) => r.sectionId);
}

/** Whether a member takes a section's period on a day, covering for its teacher. */
export async function coversPeriod(tx: Tx, schoolId: string, membershipId: string, sectionId: string, date: string, periodNo: number) {
  if (!IsoDate.safeParse(date).success || periodNo <= REGISTER_PERIOD) return false;
  const row = await tx.periodCover.findFirst({
    where: { schoolId, coverId: membershipId, sectionId, date: dayDate(date)!, periodNo },
    select: { id: true },
  });
  return !!row;
}
