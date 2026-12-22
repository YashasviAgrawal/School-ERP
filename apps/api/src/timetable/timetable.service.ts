import { Inject, Injectable } from "@nestjs/common";
import {
  type CoverEntry,
  type BellScheduleView,
  type BellSetup,
  type Clash,
  type CopyDay,
  type CopyDayResult,
  DAY_NAMES,
  type HolidayList,
  type HolidayView,
  type MyTimetable,
  type SaveBellSchedule,
  type SaveHoliday,
  type SectionTimetable,
  type SetSlot,
  type SlotView,
  type TeacherLoad,
  type TeacherWeek,
  type WeekEntry,
  clock,
  dayOfWeek,
  sectionLabel,
  toHhmm,
  toMinutes,
} from "@erp/contracts";
import { currentSession } from "../academics/academics.service";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { rollsToday } from "../attendance/periods";
import { type SchoolCalendar, type Session, type Wing, loadCalendar, loadWings } from "./calendar";
import { myStudent } from "./family";

type SlotRow = {
  id: string;
  sectionId: string;
  day: number;
  periodNo: number;
  subjectId: string | null;
  membershipId: string | null;
  label: string | null;
};

const window = (w: Wing | null, periodNo: number) => w?.times.get(periodNo) ?? null;
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
const span = (t: { start: number; end: number }) => `${clock(toHhmm(t.start))}–${clock(toHhmm(t.end))}`;

/**
 * Wings and bell timings, the weekly timetable and holidays (Module 7).
 * Everything is the current year's unless a year is named.
 */
@Injectable()
export class TimetableService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private async session(tx: Tx, schoolId: string, id?: string | null): Promise<Session> {
    if (!id) return currentSession(tx, schoolId);
    if (!UUID.test(id)) throw Errors.notFound("Academic year");
    const s = await tx.academicSession.findFirst({ where: { id, schoolId } });
    if (!s) throw Errors.notFound("Academic year");
    return s;
  }

  private open(s: Session) {
    if (s.status === "closed") throw Errors.conflict("YEAR_CLOSED", `${s.name} is closed.`);
  }

  // -------------------------------------------------------------------------
  // Wings
  // -------------------------------------------------------------------------

  bells(c: SchoolCtx, sessionId?: string): Promise<BellSetup> {
    return this.run(c, async (tx) => {
      const session = await this.session(tx, c.who.schoolId, sessionId);
      return this.bellSetup(tx, c.who.schoolId, session);
    });
  }

  private async bellSetup(tx: Tx, schoolId: string, session: Session): Promise<BellSetup> {
    const [wings, classes] = await Promise.all([
      loadWings(tx, schoolId, session.id),
      tx.schoolClass.findMany({
        where: { schoolId, sessionId: session.id },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
    ]);
    const nameOf = new Map(classes.map((k) => [k.id, k.name]));
    const order = new Map(classes.map((k, i) => [k.id, i]));
    const placed = new Set(wings.flatMap((w) => w.classIds));
    return {
      sessionId: session.id,
      sessionName: session.name,
      schedules: wings.map((w) => this.wingView(w, nameOf, order)),
      unassigned: classes.filter((k) => !placed.has(k.id)),
    };
  }

  private wingView(w: Wing, nameOf: Map<string, string>, order: Map<string, number>): BellScheduleView {
    return {
      id: w.id,
      name: w.name,
      days: w.days,
      rows: w.rows,
      periods: w.times.size,
      classes: [...w.classIds].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)).map((id) => ({ id, name: nameOf.get(id) ?? "" })),
    };
  }

  createBells(c: SchoolCtx, input: SaveBellSchedule): Promise<BellSetup> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      if (await tx.bellSchedule.findFirst({ where: { schoolId, sessionId: session.id, name: { equals: input.name.trim(), mode: "insensitive" } } }))
        throw Errors.conflict("NAME_TAKEN", `There is already a wing called ${input.name.trim()}.`);
      const w = await tx.bellSchedule.create({ data: { schoolId, sessionId: session.id, name: input.name.trim(), days: input.days } });
      await this.writeRows(tx, schoolId, w.id, input.rows);
      const moved = await this.placeClasses(tx, schoolId, session.id, w.id, input.classIds ?? []);
      await this.checkFits(tx, schoolId, session.id);
      await auditBy(tx, c, {
        action: "bells.create",
        entity: "bell_schedule",
        entityId: w.id,
        subject: w.name,
        after: { days: input.days.map((d) => DAY_NAMES[d - 1]).join(", "), periods: input.rows.filter((r) => r.kind === "period").length, classes: moved },
      });
      return this.bellSetup(tx, schoolId, session);
    });
  }

  updateBells(c: SchoolCtx, id: string, input: SaveBellSchedule): Promise<BellSetup> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const w = await this.findWing(tx, schoolId, id);
      const session = await this.session(tx, schoolId, w.sessionId);
      this.open(session);
      const name = input.name.trim();
      if (await tx.bellSchedule.findFirst({ where: { schoolId, sessionId: session.id, name: { equals: name, mode: "insensitive" }, id: { not: id } } }))
        throw Errors.conflict("NAME_TAKEN", `There is already a wing called ${name}.`);
      const before = (await loadWings(tx, schoolId, session.id)).find((x) => x.id === id)!;
      await tx.bellSchedule.update({ where: { id }, data: { name, days: input.days } });
      await tx.bellPeriod.deleteMany({ where: { schoolId, scheduleId: id } });
      await this.writeRows(tx, schoolId, id, input.rows);
      const classes = await this.placeClasses(tx, schoolId, session.id, id, input.classIds ?? []);
      await this.checkFits(tx, schoolId, session.id);
      const describe = (days: number[], rows: { kind: string; starts: string; ends: string }[]) => ({
        days: days.map((d) => DAY_NAMES[d - 1]).join(", "),
        periods: rows.filter((r) => r.kind === "period").length,
        day: rows.length ? `${rows[0]!.starts}–${rows[rows.length - 1]!.ends}` : "",
      });
      await auditBy(tx, c, {
        action: "bells.update",
        entity: "bell_schedule",
        entityId: id,
        subject: name,
        before: { name: before.name, ...describe(before.days, before.rows) },
        after: { name, ...describe(input.days, input.rows), classes },
      });
      return this.bellSetup(tx, schoolId, session);
    });
  }

  deleteBells(c: SchoolCtx, id: string): Promise<BellSetup> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const w = await this.findWing(tx, schoolId, id);
      const session = await this.session(tx, schoolId, w.sessionId);
      this.open(session);
      await tx.schoolClass.updateMany({ where: { schoolId, bellScheduleId: id }, data: { bellScheduleId: null } });
      await tx.bellSchedule.delete({ where: { id } });
      // its classes now follow the first wing left: their timetables must still fit
      await this.checkFits(tx, schoolId, session.id);
      await auditBy(tx, c, { action: "bells.delete", entity: "bell_schedule", entityId: id, subject: w.name });
      return this.bellSetup(tx, schoolId, session);
    });
  }

  private async findWing(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Wing");
    const w = await tx.bellSchedule.findFirst({ where: { id, schoolId } });
    if (!w) throw Errors.notFound("Wing");
    return w;
  }

  private async writeRows(tx: Tx, schoolId: string, scheduleId: string, rows: SaveBellSchedule["rows"]) {
    let n = 0;
    await tx.bellPeriod.createMany({
      data: rows.map((r, i) => ({
        schoolId,
        scheduleId,
        position: i + 1,
        kind: r.kind,
        periodNo: r.kind === "period" ? ++n : null,
        label: r.label?.trim() || null,
        startMin: toMinutes(r.starts),
        endMin: toMinutes(r.ends),
      })),
    });
  }

  /** The wing's classes become exactly these; returns their names. */
  private async placeClasses(tx: Tx, schoolId: string, sessionId: string, wingId: string, classIds: string[]) {
    const ids = [...new Set(classIds)];
    const classes = ids.length ? await tx.schoolClass.findMany({ where: { schoolId, sessionId, id: { in: ids } }, select: { id: true, name: true } }) : [];
    if (classes.length !== ids.length) throw Errors.notFound("Class");
    await tx.schoolClass.updateMany({ where: { schoolId, bellScheduleId: wingId, id: { notIn: ids } }, data: { bellScheduleId: null } });
    if (ids.length) await tx.schoolClass.updateMany({ where: { schoolId, id: { in: ids } }, data: { bellScheduleId: wingId } });
    return classes.map((k) => k.name).join(", ");
  }

  /** Every timetable cell must still be a period of its class's wing on one of its days. */
  private async checkFits(tx: Tx, schoolId: string, sessionId: string) {
    const cal = await loadCalendar(tx, schoolId, await this.session(tx, schoolId, sessionId));
    const slots = await tx.timetableSlot.findMany({
      where: { schoolId, section: { class: { sessionId } } },
      select: { day: true, periodNo: true, section: { select: { name: true, classId: true, class: { select: { name: true } } } } },
    });
    const bad = new Map<string, number>();
    for (const s of slots) {
      const w = cal.wingOf(s.section.classId);
      const fits = w ? w.days.includes(s.day) && w.times.has(s.periodNo) : false;
      if (!fits) {
        const label = sectionLabel(s.section.class.name, s.section.name);
        bad.set(label, (bad.get(label) ?? 0) + 1);
      }
    }
    if (bad.size) {
      const list = [...bad.entries()].map(([l, n]) => `${l} (${n})`).join(", ");
      throw Errors.conflict(
        "TIMETABLE_DOESNT_FIT",
        `Some timetable periods would fall outside the wing's days or periods: ${list}. Empty those periods first, or keep the periods and days they use.`,
      );
    }
  }

  // -------------------------------------------------------------------------
  // A section's week
  // -------------------------------------------------------------------------

  private async findSection(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Section");
    const s = await tx.section.findFirst({
      where: { id, schoolId },
      include: {
        class: { include: { session: true } },
        assignments: { where: { kind: "class_teacher" }, include: { membership: { include: { user: { select: { name: true } } } } } },
      },
    });
    if (!s) throw Errors.notFound("Section");
    return s;
  }

  section(c: SchoolCtx, sectionId: string): Promise<SectionTimetable> {
    return this.run(c, (tx) => this.sectionView(tx, c.who.schoolId, sectionId));
  }

  private async sectionView(tx: Tx, schoolId: string, sectionId: string): Promise<SectionTimetable> {
    const s = await this.findSection(tx, schoolId, sectionId);
    const cal = await loadCalendar(tx, schoolId, s.class.session);
    const wing = cal.wingOf(s.classId);
    const [slots, classSubjects, teachers] = await Promise.all([
      tx.timetableSlot.findMany({
        where: { schoolId, sectionId },
        orderBy: [{ day: "asc" }, { periodNo: "asc" }],
        include: { subject: { select: { id: true, name: true } }, membership: { select: { id: true, user: { select: { name: true } } } } },
      }),
      tx.classSubject.findMany({
        where: { schoolId, classId: s.classId },
        include: { subject: { select: { id: true, name: true } } },
        orderBy: { subject: { name: "asc" } },
      }),
      tx.teacherAssignment.findMany({
        where: { schoolId, sectionId, kind: "subject_teacher" },
        include: { membership: { select: { id: true, user: { select: { name: true } } } } },
      }),
    ]);
    const teacherOf = new Map(teachers.map((t) => [t.subjectId, { membershipId: t.membership.id, name: t.membership.user.name }]));
    const nameOf = new Map(
      (await tx.schoolClass.findMany({ where: { schoolId, sessionId: s.class.sessionId }, select: { id: true, name: true, position: true } })).map((k) => [
        k.id,
        k.name,
      ]),
    );
    return {
      section: { id: s.id, label: sectionLabel(s.class.name, s.name), classId: s.classId, classTeacher: s.assignments[0]?.membership.user.name ?? null },
      schedule: wing ? this.wingView(wing, nameOf, new Map()) : null,
      days: cal.daysOf(s.classId),
      slots: slots.map((x): SlotView => ({
        day: x.day,
        periodNo: x.periodNo,
        subject: x.subject,
        teacher: x.membership ? { membershipId: x.membership.id, name: x.membership.user.name } : null,
        label: x.label,
      })),
      subjects: classSubjects.map((cs) => ({
        subjectId: cs.subjectId,
        name: cs.subject.name,
        wanted: cs.periodsPerWeek,
        placed: slots.filter((x) => x.subjectId === cs.subjectId).length,
        teacher: teacherOf.get(cs.subjectId) ?? null,
      })),
    };
  }

  /**
   * Where a teacher would have to be at the same time as this cell, by clock
   * time: a junior-wing period overlapping a senior-wing one counts.
   */
  private async clashFor(
    tx: Tx,
    cal: SchoolCalendar,
    schoolId: string,
    cell: { sectionId: string; classId: string; day: number; periodNo: number },
    membershipId: string,
  ) {
    const mine = window(cal.wingOf(cell.classId), cell.periodNo);
    if (!mine) return null;
    const others = await tx.timetableSlot.findMany({
      where: { schoolId, membershipId, day: cell.day, NOT: { sectionId: cell.sectionId, periodNo: cell.periodNo } },
      include: { section: { select: { name: true, classId: true, class: { select: { name: true, sessionId: true } } } } },
    });
    for (const o of others) {
      if (o.section.class.sessionId !== cal.session.id) continue;
      const theirs = window(cal.wingOf(o.section.classId), o.periodNo);
      if (theirs && overlaps(mine, theirs)) return { label: sectionLabel(o.section.class.name, o.section.name), periodNo: o.periodNo, time: theirs };
    }
    return null;
  }

  setSlot(c: SchoolCtx, sectionId: string, input: SetSlot): Promise<SectionTimetable> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findSection(tx, schoolId, sectionId);
      this.open(s.class.session);
      const cal = await loadCalendar(tx, schoolId, s.class.session);
      const label = sectionLabel(s.class.name, s.name);
      const where = `${label}, ${DAY_NAMES[input.day - 1]} period ${input.periodNo}`;
      await this.writeSlot(tx, c, cal, { id: s.id, classId: s.classId, label }, input, where);
      return this.sectionView(tx, schoolId, sectionId);
    });
  }

  private async writeSlot(
    tx: Tx,
    c: SchoolCtx,
    cal: SchoolCalendar,
    s: { id: string; classId: string; label: string },
    input: SetSlot,
    where: string,
    audit = true,
  ) {
    const schoolId = c.who.schoolId;
    const wing = cal.wingOf(s.classId);
    if (!wing) throw Errors.conflict("NO_WING", "Set up the school's bell timings first: the timetable is made of their periods.");
    if (!wing.days.includes(input.day)) throw Errors.validation(`${DAY_NAMES[input.day - 1]} is not a school day for ${s.label}.`);
    if (!wing.times.has(input.periodNo)) throw Errors.validation(`${wing.name} has no period ${input.periodNo}.`);

    const subjectId = input.subjectId ?? null;
    const membershipId = input.membershipId ?? null;
    const labelText = input.label?.trim() || null;
    const existing = await tx.timetableSlot.findFirst({
      where: { schoolId, sectionId: s.id, day: input.day, periodNo: input.periodNo },
      include: { subject: { select: { name: true } }, membership: { select: { user: { select: { name: true } } } } },
    });
    const beforeText = existing ? [existing.subject?.name ?? existing.label, existing.membership?.user.name].filter(Boolean).join(" with ") : null;

    if (!subjectId && !membershipId && !labelText) {
      if (existing) {
        await tx.timetableSlot.delete({ where: { id: existing.id } });
        if (audit) await auditBy(tx, c, { action: "timetable.clear", entity: "section", entityId: s.id, subject: where, before: { period: beforeText } });
      }
      return { ok: true as const };
    }

    let subjectName: string | null = null;
    if (subjectId) {
      if (!UUID.test(subjectId)) throw Errors.notFound("Subject");
      const sub = await tx.subject.findFirst({ where: { id: subjectId, schoolId }, select: { name: true, active: true } });
      if (!sub) throw Errors.notFound("Subject");
      if (!sub.active) throw Errors.validation(`${sub.name} is switched off. Switch it on under Subjects to use it.`);
      subjectName = sub.name;
    }
    let teacherName: string | null = null;
    if (membershipId) {
      if (!UUID.test(membershipId)) throw Errors.notFound("Teacher");
      const m = await tx.membership.findFirst({
        where: { id: membershipId, schoolId, status: "active", role: { audience: "staff" } },
        select: { user: { select: { name: true } } },
      });
      if (!m) throw Errors.notFound("Teacher");
      teacherName = m.user.name;
      const clash = await this.clashFor(tx, cal, schoolId, { sectionId: s.id, classId: s.classId, day: input.day, periodNo: input.periodNo }, membershipId);
      if (clash)
        throw Errors.conflict(
          "TEACHER_BUSY",
          `${teacherName} is teaching ${clash.label} then (period ${clash.periodNo}, ${span(clash.time)} on ${DAY_NAMES[input.day - 1]}).`,
        );
    }
    const data = { subjectId, membershipId, label: labelText };
    if (existing) await tx.timetableSlot.update({ where: { id: existing.id }, data });
    else await tx.timetableSlot.create({ data: { schoolId, sectionId: s.id, day: input.day, periodNo: input.periodNo, ...data } });
    const afterText = [subjectName ?? labelText, teacherName].filter(Boolean).join(" with ");
    if (audit && afterText !== beforeText)
      await auditBy(tx, c, {
        action: "timetable.set",
        entity: "section",
        entityId: s.id,
        subject: where,
        before: beforeText ? { period: beforeText } : null,
        after: { period: afterText },
      });
    return { ok: true as const };
  }

  copyDay(c: SchoolCtx, sectionId: string, input: CopyDay): Promise<CopyDayResult> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const s = await this.findSection(tx, schoolId, sectionId);
      this.open(s.class.session);
      const cal = await loadCalendar(tx, schoolId, s.class.session);
      const label = sectionLabel(s.class.name, s.name);
      const from = await tx.timetableSlot.findMany({ where: { schoolId, sectionId, day: input.from } });
      const days = [...new Set(input.to)].filter((d) => d !== input.from);
      const skipped: string[] = [];
      let copied = 0;
      for (const day of days) {
        for (const x of from) {
          const cell = { day, periodNo: x.periodNo, subjectId: x.subjectId, membershipId: x.membershipId, label: x.label };
          try {
            await this.writeSlot(tx, c, cal, { id: s.id, classId: s.classId, label }, cell, "", false);
            copied++;
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            skipped.push(`${DAY_NAMES[day - 1]} period ${x.periodNo}: ${msg}`);
          }
        }
      }
      if (copied)
        await auditBy(tx, c, {
          action: "timetable.copy",
          entity: "section",
          entityId: s.id,
          subject: label,
          after: { from: DAY_NAMES[input.from - 1], to: days.map((d) => DAY_NAMES[d - 1]).join(", "), periods: copied },
        });
      return { timetable: await this.sectionView(tx, schoolId, sectionId), copied, skipped };
    });
  }

  // -------------------------------------------------------------------------
  // Teachers
  // -------------------------------------------------------------------------

  private entries(
    cal: SchoolCalendar,
    slots: (SlotRow & {
      section: { name: string; classId: string; class: { name: string } };
      subject: { name: string } | null;
      membership: { user: { name: string } } | null;
    })[],
  ) {
    const out: WeekEntry[] = [];
    for (const x of slots) {
      const t = window(cal.wingOf(x.section.classId), x.periodNo);
      if (!t) continue;
      out.push({
        day: x.day,
        periodNo: x.periodNo,
        starts: toHhmm(t.start),
        ends: toHhmm(t.end),
        section: { id: x.sectionId, label: sectionLabel(x.section.class.name, x.section.name) },
        subject: x.subject?.name ?? null,
        teacher: x.membership?.user.name ?? null,
        label: x.label,
      });
    }
    return out.sort((a, b) => a.day - b.day || toMinutes(a.starts) - toMinutes(b.starts));
  }

  private slotInclude = {
    section: { select: { name: true, classId: true, class: { select: { name: true } } } },
    subject: { select: { name: true } },
    membership: { select: { user: { select: { name: true } } } },
  } as const;

  teachers(c: SchoolCtx): Promise<TeacherLoad[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const [staff, slots, assigned] = await Promise.all([
        tx.membership.findMany({
          where: { schoolId, status: "active", role: { audience: "staff" }, user: { active: true } },
          select: { id: true, user: { select: { name: true } }, role: { select: { name: true, key: true } } },
        }),
        tx.timetableSlot.findMany({
          where: { schoolId, membershipId: { not: null }, section: { class: { sessionId: session.id } } },
          select: { membershipId: true, sectionId: true },
        }),
        tx.teacherAssignment.findMany({ where: { schoolId, section: { class: { sessionId: session.id } } }, select: { membershipId: true } }),
      ]);
      const teaches = new Set([...slots.map((s) => s.membershipId), ...assigned.map((a) => a.membershipId)]);
      return staff
        .filter((m) => teaches.has(m.id) || m.role.key === "teacher")
        .map((m) => {
          const mine = slots.filter((s) => s.membershipId === m.id);
          return { membershipId: m.id, name: m.user.name, role: m.role.name, periods: mine.length, sections: new Set(mine.map((s) => s.sectionId)).size };
        })
        .sort((a, b) => b.periods - a.periods || a.name.localeCompare(b.name));
    });
  }

  teacherWeek(c: SchoolCtx, membershipId: string): Promise<TeacherWeek> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if (!UUID.test(membershipId)) throw Errors.notFound("Teacher");
      const m = await tx.membership.findFirst({
        where: { id: membershipId, schoolId, role: { audience: "staff" } },
        select: { id: true, user: { select: { name: true } } },
      });
      if (!m) throw Errors.notFound("Teacher");
      return this.weekOf(tx, schoolId, { membershipId: m.id, name: m.user.name });
    });
  }

  private async weekOf(tx: Tx, schoolId: string, teacher: { membershipId: string; name: string }): Promise<TeacherWeek> {
    const cal = await loadCalendar(tx, schoolId);
    const slots = await tx.timetableSlot.findMany({
      where: { schoolId, membershipId: teacher.membershipId, section: { class: { sessionId: cal.session.id } } },
      include: this.slotInclude,
    });
    const entries = this.entries(cal, slots);
    const days = [...new Set(cal.wings.length ? cal.wings.flatMap((w) => w.days) : [1, 2, 3, 4, 5, 6])].sort((a, b) => a - b);
    return { teacher, days, entries, periods: entries.length };
  }

  /** Teachers who would be in two places at once, for the timetable's warnings (a wing's times changed after the cells were set). */
  clashes(c: SchoolCtx): Promise<Clash[]> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const slots = await tx.timetableSlot.findMany({
        where: { schoolId, membershipId: { not: null }, section: { class: { sessionId: cal.session.id } } },
        include: this.slotInclude,
      });
      const out: Clash[] = [];
      const byTeacherDay = new Map<string, typeof slots>();
      for (const s of slots) {
        const k = `${s.membershipId}:${s.day}`;
        byTeacherDay.set(k, [...(byTeacherDay.get(k) ?? []), s]);
      }
      for (const list of byTeacherDay.values()) {
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const x = { s: list[i]!, t: window(cal.wingOf(list[i]!.section.classId), list[i]!.periodNo) };
            const y = { s: list[j]!, t: window(cal.wingOf(list[j]!.section.classId), list[j]!.periodNo) };
            if (x.t && y.t && overlaps(x.t, y.t)) {
              // the earlier period first; at the same time, the sections in name order
              const label = (v: typeof x) => sectionLabel(v.s.section.class.name, v.s.section.name);
              const [p, q] = (x.t.start - y.t.start || label(x).localeCompare(label(y), "en", { numeric: true })) <= 0 ? [x, y] : [y, x];
              const [a, b, ta, tb, la, lb] = [p.s, q.s, p.t!, q.t!, label(p), label(q)];
              out.push({
                teacher: a.membership?.user.name ?? "",
                day: a.day,
                message: `${a.membership?.user.name ?? "A teacher"} has ${la} period ${a.periodNo} (${span(ta)}) and ${lb} period ${b.periodNo} (${span(tb)}) on ${DAY_NAMES[a.day - 1]}.`,
              });
            }
          }
      }
      return out.sort((a, b) => a.day - b.day || a.teacher.localeCompare(b.teacher));
    });
  }

  // -------------------------------------------------------------------------
  // The app
  // -------------------------------------------------------------------------

  mine(c: SchoolCtx, studentId?: string): Promise<MyTimetable> {
    if (!c.who.modules.includes("timetable")) throw Errors.moduleOff("Timetable");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const todayDay = dayOfWeek(cal.today);
      if (c.who.audience === "staff") {
        const me = await tx.membership.findFirstOrThrow({ where: { id: c.who.membershipId, schoolId }, select: { user: { select: { name: true } } } });
        const week = await this.weekOf(tx, schoolId, { membershipId: c.who.membershipId, name: me.user.name });
        const closed = cal.holidays.find((h) => h.startsOn <= cal.today && cal.today <= h.endsOn && !h.classIds.length);
        const { covers, awayToday } = await this.coverToday(tx, schoolId, cal, c.who.membershipId, week.entries);
        const rolls = c.who.modules.includes("attendance") && !awayToday ? await rollsToday(tx, schoolId, cal, c.who.membershipId) : [];
        return {
          kind: "teacher",
          title: me.user.name,
          today: cal.today,
          todayDay,
          days: week.days,
          rows: [],
          entries: week.entries,
          closedToday: closed?.title ?? (week.days.includes(todayDay) ? null : `${DAY_NAMES[todayDay - 1]} is not a school day`),
          covers,
          awayToday,
          rolls,
        };
      }
      const child = await myStudent(tx, c, cal.session.id, studentId);
      if (!child.section) throw Errors.notFound("This year's class");
      const slots = await tx.timetableSlot.findMany({ where: { schoolId, sectionId: child.section.id }, include: this.slotInclude });
      const wing = cal.wingOf(child.section.classId);
      const today = cal.state(child.section.classId, cal.today);
      return {
        kind: "section",
        title: child.section.label,
        today: cal.today,
        todayDay,
        days: cal.daysOf(child.section.classId),
        rows: wing?.rows ?? [],
        entries: this.entries(cal, slots),
        closedToday: today.state === "holiday" || today.state === "off" ? today.reason : null,
        covers: [],
        awayToday: null,
        rolls: [],
      };
    });
  }

  /** A teacher's cover today: what they take for absent colleagues, and, if they are away, how much of their day is covered. */
  private async coverToday(tx: Tx, schoolId: string, cal: SchoolCalendar, membershipId: string, entries: WeekEntry[]) {
    const on = dayDate(cal.today)!;
    const todayDay = dayOfWeek(cal.today);
    const [rows, away] = await Promise.all([
      tx.periodCover.findMany({
        where: { schoolId, coverId: membershipId, date: on },
        select: {
          sectionId: true,
          periodNo: true,
          section: { select: { name: true, classId: true, class: { select: { name: true } } } },
          absence: { select: { membership: { select: { user: { select: { name: true } } } } } },
        },
      }),
      tx.staffAbsence.findFirst({
        where: { schoolId, membershipId, date: on },
        select: { reason: true, _count: { select: { covers: { where: { periodNo: { gt: 0 } } } } } },
      }),
    ]);
    const slots = rows.length
      ? await tx.timetableSlot.findMany({
          where: { schoolId, day: todayDay, OR: rows.map((r) => ({ sectionId: r.sectionId, periodNo: r.periodNo })) },
          select: { sectionId: true, periodNo: true, label: true, subject: { select: { name: true } } },
        })
      : [];
    const covers: CoverEntry[] = rows
      .map((r) => {
        const slot = slots.find((x) => x.sectionId === r.sectionId && x.periodNo === r.periodNo);
        const t = r.periodNo ? window(cal.wingOf(r.section.classId), r.periodNo) : null;
        return {
          periodNo: r.periodNo,
          starts: t ? toHhmm(t.start) : null,
          ends: t ? toHhmm(t.end) : null,
          section: { id: r.sectionId, label: sectionLabel(r.section.class.name, r.section.name) },
          subject: slot?.subject?.name ?? null,
          label: slot?.label ?? null,
          for: r.absence.membership.user.name,
        };
      })
      .filter((x) => x.periodNo === 0 || x.starts)
      .sort((a, b) => (a.starts ?? "").localeCompare(b.starts ?? ""));
    const mine = entries.filter((e) => e.day === todayDay).length;
    return { covers, awayToday: away ? { reason: away.reason, covered: away._count.covers, periods: mine } : null };
  }

  // -------------------------------------------------------------------------
  // Holidays
  // -------------------------------------------------------------------------

  holidays(c: SchoolCtx, sessionId?: string): Promise<HolidayList> {
    return this.run(c, async (tx) => {
      const session = await this.session(tx, c.who.schoolId, sessionId);
      return this.holidayList(tx, c.who.schoolId, session);
    });
  }

  private async holidayList(tx: Tx, schoolId: string, session: Session): Promise<HolidayList> {
    const [rows, classes] = await Promise.all([
      tx.holiday.findMany({ where: { schoolId, sessionId: session.id }, orderBy: [{ startsOn: "asc" }, { title: "asc" }] }),
      tx.schoolClass.findMany({
        where: { schoolId, sessionId: session.id },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      }),
    ]);
    const order = new Map(classes.map((k, i) => [k.id, i]));
    const nameOf = new Map(classes.map((k) => [k.id, k.name]));
    return {
      sessionId: session.id,
      sessionName: session.name,
      startsOn: isoDay(session.startsOn)!,
      endsOn: isoDay(session.endsOn)!,
      items: rows.map((h): HolidayView => {
        const from = isoDay(h.startsOn)!;
        const to = isoDay(h.endsOn)!;
        const ids = [...h.classIds].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        return {
          id: h.id,
          title: h.title,
          startsOn: from,
          endsOn: to,
          days: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1,
          classIds: ids,
          appliesTo: ids.length ? ids.map((id) => nameOf.get(id) ?? "").join(", ") : "Whole school",
        };
      }),
    };
  }

  private async checkHoliday(tx: Tx, schoolId: string, session: Session, input: SaveHoliday) {
    const from = isoDay(session.startsOn)!;
    const to = isoDay(session.endsOn)!;
    if (input.startsOn < from || input.endsOn > to) throw Errors.validation(`Pick dates within ${session.name} (${from} to ${to}).`);
    const ids = [...new Set(input.classIds ?? [])];
    if (ids.length && (await tx.schoolClass.count({ where: { schoolId, sessionId: session.id, id: { in: ids } } })) !== ids.length)
      throw Errors.notFound("Class");
    return ids;
  }

  createHoliday(c: SchoolCtx, input: SaveHoliday): Promise<HolidayList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const classIds = await this.checkHoliday(tx, schoolId, session, input);
      const h = await tx.holiday.create({
        data: {
          schoolId,
          sessionId: session.id,
          title: input.title.trim(),
          startsOn: dayDate(input.startsOn)!,
          endsOn: dayDate(input.endsOn)!,
          classIds,
          createdBy: c.who.userId,
        },
      });
      const list = await this.holidayList(tx, schoolId, session);
      const v = list.items.find((x) => x.id === h.id)!;
      await auditBy(tx, c, {
        action: "holiday.create",
        entity: "holiday",
        entityId: h.id,
        subject: h.title,
        after: { from: v.startsOn, to: v.endsOn, for: v.appliesTo },
      });
      return list;
    });
  }

  updateHoliday(c: SchoolCtx, id: string, input: SaveHoliday): Promise<HolidayList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const h = await this.findHoliday(tx, schoolId, id);
      const session = await this.session(tx, schoolId, h.sessionId);
      this.open(session);
      const before = (await this.holidayList(tx, schoolId, session)).items.find((x) => x.id === id)!;
      const classIds = await this.checkHoliday(tx, schoolId, session, input);
      await tx.holiday.update({
        where: { id },
        data: { title: input.title.trim(), startsOn: dayDate(input.startsOn)!, endsOn: dayDate(input.endsOn)!, classIds },
      });
      const list = await this.holidayList(tx, schoolId, session);
      const after = list.items.find((x) => x.id === id)!;
      await auditBy(tx, c, {
        action: "holiday.update",
        entity: "holiday",
        entityId: id,
        subject: after.title,
        before: { title: before.title, from: before.startsOn, to: before.endsOn, for: before.appliesTo },
        after: { title: after.title, from: after.startsOn, to: after.endsOn, for: after.appliesTo },
      });
      return list;
    });
  }

  deleteHoliday(c: SchoolCtx, id: string): Promise<HolidayList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const h = await this.findHoliday(tx, schoolId, id);
      const session = await this.session(tx, schoolId, h.sessionId);
      this.open(session);
      await tx.holiday.delete({ where: { id } });
      await auditBy(tx, c, {
        action: "holiday.delete",
        entity: "holiday",
        entityId: id,
        subject: h.title,
        before: { from: isoDay(h.startsOn), to: isoDay(h.endsOn) },
      });
      return this.holidayList(tx, schoolId, session);
    });
  }

  private async findHoliday(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Holiday");
    const h = await tx.holiday.findFirst({ where: { id, schoolId } });
    if (!h) throw Errors.notFound("Holiday");
    return h;
  }
}
