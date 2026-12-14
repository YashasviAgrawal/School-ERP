import { and, asc, count, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { AppError, Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { audit } from "@/server/core/audit";
import { emit } from "@/server/core/events/emit";
import { getSettings } from "@/server/core/settings";
import { photoSrc } from "@/server/core/files";
import type { PermissionSet } from "@/server/core/rbac/engine";
import { academicSessions, classes, enrollments, sections, teacherAssignments } from "@/server/core/academics/schema";
import { staff, students } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { dayKinds, type DayInfo } from "@/server/core/calendar";
import { addDays, eachDay, fmtDate, monthBounds, todayISO } from "@/lib/dates";
import { attendanceCovers, attendanceDays, attendanceRecords, ATTENDANCE_STATUSES, type AttendanceStatus } from "./schema";

export { ATTENDANCE_STATUSES, type AttendanceStatus };

export type AttendanceActor = {
  schoolId: string;
  userId: string;
  name: string;
  ip?: string | null;
  perms: PermissionSet;
  timeZone: string;
  surface: "teacher" | "admin";
  canEditClosed?: boolean;
};

type Counts = Record<AttendanceStatus, number>;
const zero = (): Counts => ({ present: 0, absent: 0, late: 0, leave: 0 });
const fullName = (s: { firstName: string; lastName: string | null }) => [s.firstName, s.lastName].filter(Boolean).join(" ");
export const STATUS_LABEL: Record<AttendanceStatus, string> = { present: "Present", absent: "Absent", late: "Late", leave: "Leave" };

/** present + late count as attended; absent and leave don't. Holidays and unmarked days are left out. */
export function percentOf(c: Counts) {
  const days = c.present + c.absent + c.late + c.leave;
  return days ? Math.round(((c.present + c.late) / days) * 1000) / 10 : null;
}

/* -------------------------------------------------------------- the section */

export async function sectionInfo(tx: Tx, schoolId: string, sectionId: string) {
  const [row] = await tx
    .select({
      id: sections.id,
      name: sections.name,
      short: classes.shortName,
      className: classes.name,
      sessionId: sections.sessionId,
      sessionName: academicSessions.name,
      startDate: academicSessions.startDate,
      endDate: academicSessions.endDate,
      sessionStatus: academicSessions.status,
    })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(academicSessions, eq(academicSessions.id, sections.sessionId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.id, sectionId)));
  if (!row) throw Errors.notFound("Class");
  return { ...row, label: `${row.short}-${row.name}`, session: { id: row.sessionId, name: row.sessionName, startDate: row.startDate, endDate: row.endDate, status: row.sessionStatus } };
}

/** Students in the section on that day (enrollment dates decide, so joiners and leavers are right). */
export async function rosterOn(tx: Tx, schoolId: string, sectionId: string, date: string) {
  return tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, photoUrl: students.photoUrl, gender: students.gender, rollNumber: enrollments.rollNumber })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.schoolId, schoolId),
        eq(enrollments.sectionId, sectionId),
        lte(enrollments.fromDate, date),
        or(isNull(enrollments.toDate), gte(enrollments.toDate, date)),
        isNull(students.deletedAt),
      ),
    )
    .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName), asc(students.lastName));
}

/* ------------------------------------------------------------ who may save */

export type Window = {
  canSave: boolean;
  /** why not — or, when saving is allowed, a short note ("You can correct this until midnight") */
  reason: string | null;
  /** the same note as a code, so the apps can say it in the reader's language */
  code: WindowCode | null;
  mode: "first" | "edit" | "late" | "past_edit" | null;
};

export type WindowCode =
  | "outside_session"
  | "holiday"
  | "weekly_off"
  | "future"
  | "closed"
  | "view_only"
  | "audit"
  | "until_midnight"
  | "submitted"
  | "late"
  | "past_edit"
  | "office_only";

/**
 * `cover`: the person takes this class's register on this day for an absent class teacher
 * (Timetable → Substitutions). It counts only with the attendance.mark permission itself.
 */
export function access(perms: PermissionSet, sectionId: string, cover = false) {
  const mark = perms.can("attendance.mark", { sectionId }) || (cover && perms.has("attendance.mark"));
  const editPast = perms.has("attendance.edit_past");
  const view = mark || editPast || perms.can("attendance.view", { sectionId });
  return { mark, editPast, view };
}

export function editWindow(o: {
  date: string;
  today: string;
  day: DayInfo;
  marked: boolean;
  access: { mark: boolean; editPast: boolean };
  teacherCanEditUntil: "end_of_day" | "never";
  sessionClosed: boolean;
  canEditClosed?: boolean;
}): Window {
  const no = (code: WindowCode, reason: string): Window => ({ canSave: false, reason, code, mode: null });
  const yes = (mode: NonNullable<Window["mode"]>, code: WindowCode | null, reason: string | null): Window => ({ canSave: true, reason, code, mode });
  if (o.day.kind === "outside_session") return no("outside_session", "This day is outside the session.");
  if (o.day.kind === "holiday") return no("holiday", `No attendance today — ${o.day.title ?? "holiday"}.`);
  if (o.day.kind === "weekly_off") return no("weekly_off", `No school on ${o.day.title ?? "this day"}s.`);
  if (o.date > o.today) return no("future", "Attendance is marked on the day itself.");
  if (o.sessionClosed && !o.canEditClosed) return no("closed", "This session is closed, so its attendance can't change.");
  if (!o.access.mark && !o.access.editPast) return no("view_only", "You can view this class's attendance but not mark it.");
  if (o.date === o.today) {
    if (!o.marked) return yes("first", null, null);
    if (o.access.editPast) return yes("edit", "audit", "Changes are recorded in the audit log.");
    if (o.teacherCanEditUntil === "end_of_day") return yes("edit", "until_midnight", "You can correct it until midnight.");
    return no("submitted", "Already submitted. Ask the school office to change it.");
  }
  // A register that was saved on a phone without network yesterday can still be sent.
  if (o.access.mark && !o.marked && o.date === addDays(o.today, -1)) return yes("late", "late", "Yesterday's attendance was never sent — send it now.");
  if (o.access.editPast) return yes("past_edit", "past_edit", "You're changing a past day. It will be recorded in the audit log.");
  return no("office_only", "Only the school office can change past days.");
}

/* --------------------------------------------------------- the day register */

export type RegisterStudent = {
  id: string;
  name: string;
  firstName: string;
  photo: string | null;
  rollNumber: number | null;
  status: AttendanceStatus;
  /** written ahead by an approved leave request */
  approvedLeave: boolean;
  note: string | null;
};

/** Whether this person covers the section's register on that day. */
export async function coversRegister(tx: Tx, schoolId: string, staffId: string | null, sectionId: string, date: string) {
  if (!staffId) return false;
  const [c] = await tx
    .select({ id: attendanceCovers.id })
    .from(attendanceCovers)
    .where(and(eq(attendanceCovers.schoolId, schoolId), eq(attendanceCovers.staffId, staffId), eq(attendanceCovers.sectionId, sectionId), eq(attendanceCovers.date, date)));
  return !!c;
}

/** Sections whose register this person covers on a day. */
export async function coveredRegisters(tx: Tx, schoolId: string, staffId: string | null, date: string) {
  if (!staffId) return [];
  const rows = await tx
    .select({ sectionId: attendanceCovers.sectionId })
    .from(attendanceCovers)
    .where(and(eq(attendanceCovers.schoolId, schoolId), eq(attendanceCovers.staffId, staffId), eq(attendanceCovers.date, date)));
  return rows.map((r) => r.sectionId);
}

/** access() for one day's register, counting a register cover. */
export async function registerAccess(tx: Tx, actor: Pick<AttendanceActor, "schoolId" | "perms">, sectionId: string, date: string) {
  const plain = access(actor.perms, sectionId);
  if (plain.mark || !actor.perms.has("attendance.mark")) return plain;
  return access(actor.perms, sectionId, await coversRegister(tx, actor.schoolId, actor.perms.assignments.staffId, sectionId, date));
}

export async function getRegister(tx: Tx, actor: Pick<AttendanceActor, "schoolId" | "perms" | "timeZone" | "canEditClosed">, sectionId: string, date: string) {
  const section = await sectionInfo(tx, actor.schoolId, sectionId);
  const acc = await registerAccess(tx, actor, sectionId, date);
  if (!acc.view) throw Errors.forbidden("see this class's attendance");
  const settings = await getSettings(tx, actor.schoolId);
  const today = todayISO(actor.timeZone);
  const day = (await dayKinds(tx, actor.schoolId, date, date, { sectionId, session: section.session, settings })).get(date)!;
  const roster = await rosterOn(tx, actor.schoolId, sectionId, date);
  const [marked] = await tx
    .select({
      present: attendanceDays.present,
      absent: attendanceDays.absent,
      late: attendanceDays.late,
      leave: attendanceDays.leave,
      markedAt: attendanceDays.markedAt,
      updatedAt: attendanceDays.updatedAt,
      markedBy: attendanceDays.markedBy,
      updatedBy: attendanceDays.updatedBy,
    })
    .from(attendanceDays)
    .where(and(eq(attendanceDays.sectionId, sectionId), eq(attendanceDays.date, date)));
  const names = await userNames(tx, [marked?.markedBy, marked?.updatedBy]);
  const records = roster.length
    ? await tx
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.schoolId, actor.schoolId), eq(attendanceRecords.date, date), inArray(attendanceRecords.studentId, roster.map((r) => r.id))))
    : [];
  const byStudent = new Map(records.map((r) => [r.studentId, r]));
  const list: RegisterStudent[] = roster.map((s) => {
    const r = byStudent.get(s.id);
    return {
      id: s.id,
      name: fullName(s),
      firstName: s.firstName,
      photo: photoSrc(s.photoUrl),
      rollNumber: s.rollNumber,
      status: r?.status ?? "present",
      approvedLeave: r?.source === "leave",
      note: r?.note ?? null,
    };
  });
  const window = editWindow({
    date,
    today,
    day,
    marked: !!marked,
    access: acc,
    teacherCanEditUntil: settings["attendance.teacherCanEditUntil"],
    sessionClosed: section.sessionStatus === "closed",
    canEditClosed: actor.canEditClosed,
  });
  return {
    section: { id: section.id, label: section.label, className: section.className, sessionId: section.sessionId, sessionName: section.sessionName },
    date,
    today,
    day,
    marked: marked
      ? {
          counts: { present: marked.present, absent: marked.absent, late: marked.late, leave: marked.leave },
          markedAt: marked.markedAt,
          markedBy: names.get(marked.markedBy ?? "") ?? null,
          updatedAt: marked.updatedAt,
          updatedBy: names.get(marked.updatedBy ?? "") ?? null,
        }
      : null,
    window,
    students: list,
  };
}
export type Register = Awaited<ReturnType<typeof getRegister>>;

async function userNames(tx: Tx, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const rows = await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, list));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/* ------------------------------------------------------------------ saving */

export const saveInput = z.object({
  sectionId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  entries: z
    .array(z.object({ studentId: z.string().uuid(), status: z.enum(ATTENDANCE_STATUSES), note: z.string().trim().max(200).nullish() }))
    .max(500),
  reason: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => v || null),
});
export type SaveInput = z.input<typeof saveInput>;

export async function saveRegister(tx: Tx, actor: AttendanceActor, raw: SaveInput) {
  const input = parseInput(saveInput, raw);
  const { sectionId, date } = input;
  const section = await sectionInfo(tx, actor.schoolId, sectionId);
  const acc = await registerAccess(tx, actor, sectionId, date);
  if (!acc.mark && !acc.editPast) throw Errors.forbidden("mark attendance for this class");
  const settings = await getSettings(tx, actor.schoolId);
  const today = todayISO(actor.timeZone);
  const day = (await dayKinds(tx, actor.schoolId, date, date, { sectionId, session: section.session, settings })).get(date)!;
  // Lock the section-day so two phones submitting at once can't interleave.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`attendance:${sectionId}:${date}`}))`);
  const [marked] = await tx.select().from(attendanceDays).where(and(eq(attendanceDays.sectionId, sectionId), eq(attendanceDays.date, date)));
  const window = editWindow({
    date,
    today,
    day,
    marked: !!marked,
    access: acc,
    teacherCanEditUntil: settings["attendance.teacherCanEditUntil"],
    sessionClosed: section.sessionStatus === "closed",
    canEditClosed: actor.canEditClosed,
  });
  if (!window.canSave) throw new AppError("ATTENDANCE_LOCKED", window.reason ?? "Attendance can't be changed now.", 409);

  const roster = await rosterOn(tx, actor.schoolId, sectionId, date);
  const inClass = new Map(roster.map((s) => [s.id, s]));
  const wanted = new Map<string, { status: AttendanceStatus; note: string | null }>();
  for (const e of input.entries) {
    if (!inClass.has(e.studentId)) throw Errors.validation("Someone in the list isn't in this class on that day. Refresh and try again.");
    wanted.set(e.studentId, { status: e.status, note: e.note ?? null });
  }
  const existing = roster.length
    ? await tx
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.schoolId, actor.schoolId), eq(attendanceRecords.date, date), inArray(attendanceRecords.studentId, roster.map((r) => r.id))))
    : [];
  const before = new Map(existing.map((r) => [r.studentId, r]));
  const now = new Date();
  const counts = zero();
  const finalStatus = new Map<string, AttendanceStatus>();
  const writes: (typeof attendanceRecords.$inferInsert)[] = [];
  const changes: { studentId: string; name: string; from: AttendanceStatus | null; to: AttendanceStatus }[] = [];
  for (const s of roster) {
    const w = wanted.get(s.id) ?? { status: (before.get(s.id)?.status ?? "present") as AttendanceStatus, note: before.get(s.id)?.note ?? null };
    counts[w.status]++;
    finalStatus.set(s.id, w.status);
    const prev = before.get(s.id);
    const sameStatus = prev && prev.status === w.status && prev.sectionId === sectionId;
    if (sameStatus && (prev.note ?? null) === (w.note ?? null)) continue;
    writes.push({
      schoolId: actor.schoolId,
      sessionId: section.sessionId,
      sectionId,
      studentId: s.id,
      date,
      status: w.status,
      // an approved leave the teacher keeps stays marked as approved
      source: sameStatus ? prev.source : "marked",
      note: w.note,
      markedBy: actor.userId,
      markedAt: now,
    });
    if (!prev || prev.status !== w.status) changes.push({ studentId: s.id, name: fullName(s), from: prev && marked ? prev.status : prev?.source === "leave" ? "leave" : null, to: w.status });
  }
  if (writes.length)
    await tx
      .insert(attendanceRecords)
      .values(writes)
      .onConflictDoUpdate({
        target: [attendanceRecords.studentId, attendanceRecords.date],
        set: {
          sessionId: sql`excluded.session_id`,
          sectionId: sql`excluded.section_id`,
          status: sql`excluded.status`,
          source: sql`excluded.source`,
          note: sql`excluded.note`,
          markedBy: sql`excluded.marked_by`,
          markedAt: sql`excluded.marked_at`,
        },
      });

  if (marked)
    await tx
      .update(attendanceDays)
      .set({ ...counts, updatedBy: actor.userId, updatedAt: now })
      .where(eq(attendanceDays.id, marked.id));
  else await tx.insert(attendanceDays).values({ schoolId: actor.schoolId, sessionId: section.sessionId, sectionId, date, ...counts, markedBy: actor.userId, markedAt: now });

  // Families hear about absences on the day only — never twice, and a correction if it was a mistake.
  let alerted: string[] = [];
  let withdrawn: string[] = [];
  if (date === today) {
    alerted = roster.filter((s) => finalStatus.get(s.id) === "absent" && !before.get(s.id)?.alertedAt).map((s) => s.id);
    withdrawn = roster.filter((s) => before.get(s.id)?.alertedAt && finalStatus.get(s.id) !== "absent").map((s) => s.id);
    if (alerted.length) {
      await tx.update(attendanceRecords).set({ alertedAt: now }).where(and(eq(attendanceRecords.date, date), inArray(attendanceRecords.studentId, alerted)));
      await emit(tx, actor.schoolId, "StudentMarkedAbsent", { date, sectionId, studentIds: alerted });
    }
    if (withdrawn.length) {
      await tx.update(attendanceRecords).set({ alertedAt: null }).where(and(eq(attendanceRecords.date, date), inArray(attendanceRecords.studentId, withdrawn)));
      await emit(tx, actor.schoolId, "StudentAbsenceWithdrawn", { date, sectionId, studentIds: withdrawn });
    }
  }

  // The first register of the day is ordinary work; every later change is audited.
  if (window.mode !== "first") {
    const list = changes.map((c) => `${c.name} ${c.from ? `${STATUS_LABEL[c.from].toLowerCase()} → ` : ""}${STATUS_LABEL[c.to].toLowerCase()}`);
    const what = window.mode === "late" ? "Sent late" : changes.length ? `Changed ${changes.length}` : "Re-submitted";
    await audit(tx, {
      schoolId: actor.schoolId,
      actorId: actor.userId,
      actorName: actor.name,
      surface: actor.surface,
      action: window.mode === "late" ? "attendance.marked_late" : window.mode === "past_edit" ? "attendance.past_edited" : "attendance.edited",
      entity: "attendance",
      entityId: sectionId,
      summary: `${what} — ${section.label}, ${fmtDate(date)}${list.length ? `: ${list.slice(0, 6).join(", ")}${list.length > 6 ? ` +${list.length - 6} more` : ""}` : ""}`,
      before: Object.fromEntries(changes.map((c) => [c.studentId, c.from])),
      after: Object.fromEntries(changes.map((c) => [c.studentId, c.to])),
      reason: input.reason ?? undefined,
      ip: actor.ip ?? null,
    });
  }
  return { counts, total: roster.length, changed: changes.length, alerted: alerted.length, withdrawn: withdrawn.length, mode: window.mode, savedAt: now.toISOString() };
}
export type SaveResult = Awaited<ReturnType<typeof saveRegister>>;

/* ---------------------------------------------------- leave, from requests */

/**
 * LeaveApproved: today's Absent becomes Leave, and coming days are pre-filled as Leave.
 * Days the child was present (or not a school day) are left alone.
 */
export async function applyApprovedLeave(tx: Tx, schoolId: string, studentId: string, fromDate: string, toDate: string, note = "Leave approved") {
  const last = toDate < fromDate ? fromDate : eachDay(fromDate, toDate).slice(0, 62).pop()!;
  const enrolls = await tx
    .select({ sectionId: enrollments.sectionId, sessionId: enrollments.sessionId, fromDate: enrollments.fromDate, toDate: enrollments.toDate })
    .from(enrollments)
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId), lte(enrollments.fromDate, last), or(isNull(enrollments.toDate), gte(enrollments.toDate, fromDate))));
  const touched = new Set<string>();
  let written = 0;
  for (const e of enrolls) {
    const from = e.fromDate > fromDate ? e.fromDate : fromDate;
    const to = e.toDate && e.toDate < last ? e.toDate : last;
    if (from > to) continue;
    const kinds = await dayKinds(tx, schoolId, from, to, { sectionId: e.sectionId });
    for (const d of eachDay(from, to)) {
      if (kinds.get(d)?.kind !== "working") continue;
      const [prev] = await tx.select().from(attendanceRecords).where(and(eq(attendanceRecords.studentId, studentId), eq(attendanceRecords.date, d)));
      if (prev && prev.status !== "absent") continue;
      if (prev) await tx.update(attendanceRecords).set({ status: "leave", source: "leave", note }).where(eq(attendanceRecords.id, prev.id));
      else await tx.insert(attendanceRecords).values({ schoolId, sessionId: e.sessionId, sectionId: e.sectionId, studentId, date: d, status: "leave", source: "leave", note, markedBy: null });
      written++;
      touched.add(`${e.sectionId}|${d}`);
    }
  }
  for (const key of touched) {
    const [sectionId, date] = key.split("|");
    await recountDay(tx, sectionId, date);
  }
  return written;
}

async function recountDay(tx: Tx, sectionId: string, date: string) {
  const [day] = await tx.select({ id: attendanceDays.id }).from(attendanceDays).where(and(eq(attendanceDays.sectionId, sectionId), eq(attendanceDays.date, date)));
  if (!day) return;
  const rows = await tx
    .select({ status: attendanceRecords.status, n: count() })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.sectionId, sectionId), eq(attendanceRecords.date, date)))
    .groupBy(attendanceRecords.status);
  const c = zero();
  for (const r of rows) c[r.status] = r.n;
  await tx.update(attendanceDays).set(c).where(eq(attendanceDays.id, day.id));
}

/* ----------------------------------------------------------------- reports */

/**
 * Totals per student over marked school days (holidays declared later are left out).
 * Only days whose register was taken count, so a leave written ahead doesn't.
 */
export async function attendanceTotals(
  tx: Tx,
  schoolId: string,
  opts: { sessionId: string; studentIds?: string[]; sectionIds?: string[]; from?: string; to?: string },
) {
  if (opts.studentIds && !opts.studentIds.length) return new Map<string, Counts & { percent: number | null; days: number }>();
  const r = attendanceRecords;
  const rows = await tx
    .select({ studentId: r.studentId, status: r.status, n: count() })
    .from(r)
    .innerJoin(attendanceDays, and(eq(attendanceDays.sectionId, r.sectionId), eq(attendanceDays.date, r.date)))
    .where(
      and(
        eq(r.schoolId, schoolId),
        eq(r.sessionId, opts.sessionId),
        opts.studentIds ? inArray(r.studentId, opts.studentIds) : undefined,
        opts.sectionIds ? inArray(r.sectionId, opts.sectionIds) : undefined,
        opts.from ? gte(r.date, opts.from) : undefined,
        opts.to ? lte(r.date, opts.to) : undefined,
        sql`NOT EXISTS (SELECT 1 FROM calendar_events e WHERE e.school_id = ${r.schoolId} AND e.type = 'holiday' AND ${r.date} BETWEEN e.start_date AND e.end_date AND (e.section_ids IS NULL OR ${r.sectionId} = ANY(e.section_ids)))`,
      ),
    )
    .groupBy(r.studentId, r.status);
  const out = new Map<string, Counts & { percent: number | null; days: number }>();
  for (const row of rows) {
    const c = out.get(row.studentId) ?? { ...zero(), percent: null, days: 0 };
    c[row.status] += row.n;
    out.set(row.studentId, c);
  }
  for (const c of out.values()) {
    c.days = c.present + c.absent + c.late + c.leave;
    c.percent = percentOf(c);
  }
  return out;
}

/** The office's view of one day: every section, marked or not, with counts. */
export async function dayOverview(tx: Tx, schoolId: string, session: { id: string; startDate: string; endDate: string }, date: string) {
  const settings = await getSettings(tx, schoolId);
  const secs = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName, order: classes.displayOrder, classId: classes.id })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(sections.schoolId, schoolId), eq(sections.sessionId, session.id)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const strength = await tx
    .select({ sectionId: enrollments.sectionId, n: count() })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.sessionId, session.id), lte(enrollments.fromDate, date), or(isNull(enrollments.toDate), gte(enrollments.toDate, date)), isNull(students.deletedAt)))
    .groupBy(enrollments.sectionId);
  const strengthOf = new Map(strength.map((s) => [s.sectionId, s.n]));
  const days = await tx.select().from(attendanceDays).where(and(eq(attendanceDays.schoolId, schoolId), eq(attendanceDays.date, date)));
  const dayOf = new Map(days.map((d) => [d.sectionId, d]));
  const cts = await tx
    .select({ sectionId: teacherAssignments.sectionId, name: users.name })
    .from(teacherAssignments)
    .innerJoin(staff, eq(staff.id, teacherAssignments.staffId))
    .innerJoin(users, eq(users.id, staff.userId))
    .where(and(eq(teacherAssignments.schoolId, schoolId), eq(teacherAssignments.sessionId, session.id), isNull(teacherAssignments.subjectId), eq(teacherAssignments.status, "active")));
  const ctOf = new Map(cts.map((c) => [c.sectionId, c.name]));
  const markers = await userNames(tx, days.map((d) => d.markedBy));
  const rows = [];
  for (const s of secs) {
    const kind = (await dayKinds(tx, schoolId, date, date, { sectionId: s.id, session, settings })).get(date)!;
    const d = dayOf.get(s.id);
    rows.push({
      sectionId: s.id,
      label: `${s.short}-${s.name}`,
      classId: s.classId,
      classTeacher: ctOf.get(s.id) ?? null,
      strength: strengthOf.get(s.id) ?? 0,
      day: kind,
      marked: d
        ? { present: d.present, absent: d.absent, late: d.late, leave: d.leave, markedAt: d.markedAt, markedBy: markers.get(d.markedBy ?? "") ?? null, edited: !!d.updatedAt }
        : null,
    });
  }
  const working = rows.filter((r) => r.day.kind === "working" && r.strength > 0);
  const done = working.filter((r) => r.marked);
  const total = zero();
  for (const r of done) for (const k of ATTENDANCE_STATUSES) total[k] += r.marked![k];
  return {
    rows,
    summary: {
      sections: working.length,
      marked: done.length,
      counts: total,
      percent: percentOf(total),
      schoolDay: rows.some((r) => r.day.kind === "working"),
      dayTitle: rows.find((r) => r.day.kind !== "working")?.day.title ?? null,
    },
  };
}

export type MonthDay = DayInfo & { status: AttendanceStatus | null; approvedLeave?: boolean; future: boolean; enrolled: boolean };

/** One child's month for the family app: every day coloured, plus month and session totals. */
export async function studentMonth(tx: Tx, schoolId: string, studentId: string, month: string, today: string) {
  const { start, end } = monthBounds(month);
  const enrolls = await tx
    .select({ sectionId: enrollments.sectionId, sessionId: enrollments.sessionId, fromDate: enrollments.fromDate, toDate: enrollments.toDate, sStart: academicSessions.startDate, sEnd: academicSessions.endDate })
    .from(enrollments)
    .innerJoin(academicSessions, eq(academicSessions.id, enrollments.sessionId))
    .where(and(eq(enrollments.schoolId, schoolId), eq(enrollments.studentId, studentId), lte(enrollments.fromDate, end), or(isNull(enrollments.toDate), gte(enrollments.toDate, start))))
    .orderBy(asc(enrollments.fromDate));
  const records = await tx
    .select({ date: attendanceRecords.date, status: attendanceRecords.status, source: attendanceRecords.source, sectionId: attendanceRecords.sectionId })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.schoolId, schoolId), eq(attendanceRecords.studentId, studentId), gte(attendanceRecords.date, start), lte(attendanceRecords.date, end)));
  const markedDays = enrolls.length
    ? await tx
        .select({ sectionId: attendanceDays.sectionId, date: attendanceDays.date })
        .from(attendanceDays)
        .where(and(inArray(attendanceDays.sectionId, [...new Set(enrolls.map((e) => e.sectionId))]), gte(attendanceDays.date, start), lte(attendanceDays.date, end)))
    : [];
  const taken = new Set(markedDays.map((d) => `${d.sectionId}|${d.date}`));
  const recOf = new Map(records.map((r) => [r.date, r]));
  const settings = await getSettings(tx, schoolId);
  const days: MonthDay[] = [];
  const counts = zero();
  const kindsBySection = new Map<string, Map<string, DayInfo>>();
  for (const e of enrolls)
    if (!kindsBySection.has(e.sectionId)) kindsBySection.set(e.sectionId, await dayKinds(tx, schoolId, start, end, { sectionId: e.sectionId, session: { startDate: e.sStart, endDate: e.sEnd }, settings }));
  const fallback = await dayKinds(tx, schoolId, start, end, { settings });
  for (const date of eachDay(start, end)) {
    const e = enrolls.find((x) => x.fromDate <= date && (!x.toDate || x.toDate >= date));
    const info = (e ? kindsBySection.get(e.sectionId)!.get(date) : fallback.get(date))!;
    const r = recOf.get(date);
    const counted = !!e && !!r && info.kind === "working" && taken.has(`${r.sectionId}|${date}`) && date <= today;
    if (counted) counts[r!.status]++;
    days.push({
      ...info,
      status: e && r && info.kind === "working" && (counted || r.source === "leave") ? r.status : null,
      approvedLeave: r?.source === "leave",
      future: date > today,
      enrolled: !!e,
    });
  }
  return { month, days, counts, percent: percentOf(counts), sessionId: enrolls.at(-1)?.sessionId ?? null };
}

/** The register for a month: students × days, for the office and the class teacher. */
export async function sectionMonth(tx: Tx, schoolId: string, sectionId: string, month: string, today: string) {
  const section = await sectionInfo(tx, schoolId, sectionId);
  const { start, end } = monthBounds(month);
  const from = start < section.startDate ? section.startDate : start;
  const to = end > section.endDate ? section.endDate : end;
  if (from > to) return { section, month, today, days: [] as DayInfo[], students: [], dayCounts: new Map<string, Counts>(), taken: new Set<string>() };
  const kinds = await dayKinds(tx, schoolId, from, to, { sectionId, session: section.session });
  const list = await tx
    .select({ id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, rollNumber: enrollments.rollNumber, fromDate: enrollments.fromDate, toDate: enrollments.toDate })
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(and(eq(enrollments.sectionId, sectionId), lte(enrollments.fromDate, to), or(isNull(enrollments.toDate), gte(enrollments.toDate, from)), isNull(students.deletedAt)))
    .orderBy(sql`${enrollments.rollNumber} NULLS LAST`, asc(students.firstName));
  const records = await tx
    .select({ studentId: attendanceRecords.studentId, date: attendanceRecords.date, status: attendanceRecords.status })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.sectionId, sectionId), gte(attendanceRecords.date, from), lte(attendanceRecords.date, to)));
  const takenRows = await tx
    .select({ date: attendanceDays.date })
    .from(attendanceDays)
    .where(and(eq(attendanceDays.sectionId, sectionId), gte(attendanceDays.date, from), lte(attendanceDays.date, to)));
  const taken = new Set(takenRows.map((t) => t.date));
  const grid = new Map<string, Map<string, AttendanceStatus>>();
  for (const r of records) {
    if (!taken.has(r.date) || kinds.get(r.date)?.kind !== "working") continue;
    if (!grid.has(r.studentId)) grid.set(r.studentId, new Map());
    grid.get(r.studentId)!.set(r.date, r.status);
  }
  const dayCounts = new Map<string, Counts>();
  const rows = list.map((s) => {
    const marks = grid.get(s.id) ?? new Map<string, AttendanceStatus>();
    const c = zero();
    for (const [d, st] of marks) {
      c[st]++;
      const dc = dayCounts.get(d) ?? zero();
      dc[st]++;
      dayCounts.set(d, dc);
    }
    return { id: s.id, name: fullName(s), admissionNo: s.admissionNo, rollNumber: s.rollNumber, fromDate: s.fromDate, toDate: s.toDate, marks, counts: c, percent: percentOf(c) };
  });
  return { section, month, today, days: [...kinds.values()], students: rows, dayCounts, taken };
}

/** Students below the school's attendance threshold this session (so far). */
export async function defaulters(tx: Tx, schoolId: string, sessionId: string, opts: { below?: number; sectionIds?: string[] } = {}) {
  const below = opts.below ?? (await getSettings(tx, schoolId))["attendance.defaulterBelow"];
  const totals = await attendanceTotals(tx, schoolId, { sessionId, sectionIds: opts.sectionIds });
  const low = [...totals.entries()].filter(([, t]) => t.percent !== null && t.percent < below);
  if (!low.length) return { below, rows: [] };
  const info = await tx
    .select({
      id: students.id,
      firstName: students.firstName,
      lastName: students.lastName,
      admissionNo: students.admissionNo,
      photoUrl: students.photoUrl,
      sectionId: enrollments.sectionId,
      section: sections.name,
      short: classes.shortName,
      order: classes.displayOrder,
    })
    .from(students)
    .innerJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.sessionId, sessionId), eq(enrollments.status, "active")))
    .innerJoin(sections, eq(sections.id, enrollments.sectionId))
    .innerJoin(classes, eq(classes.id, sections.classId))
    .where(and(eq(students.schoolId, schoolId), inArray(students.id, low.map(([id]) => id)), eq(students.status, "active")));
  const byId = new Map(info.map((i) => [i.id, i]));
  const rows = low
    .filter(([id]) => byId.has(id))
    .map(([id, t]) => {
      const i = byId.get(id)!;
      return { id, name: fullName(i), admissionNo: i.admissionNo, photo: photoSrc(i.photoUrl), sectionId: i.sectionId, classLabel: `${i.short}-${i.section}`, order: i.order, ...t };
    })
    .sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0) || a.order - b.order);
  return { below, rows };
}

/** For a teacher's home: each class they mark — to do, done (with counts) or no school today. */
export async function todayForSections(tx: Tx, schoolId: string, sectionIds: string[], today: string) {
  if (!sectionIds.length) return [];
  const settings = await getSettings(tx, schoolId);
  const info = await tx
    .select({ id: sections.id, name: sections.name, short: classes.shortName, order: classes.displayOrder, startDate: academicSessions.startDate, endDate: academicSessions.endDate })
    .from(sections)
    .innerJoin(classes, eq(classes.id, sections.classId))
    .innerJoin(academicSessions, eq(academicSessions.id, sections.sessionId))
    .where(and(eq(sections.schoolId, schoolId), inArray(sections.id, sectionIds)))
    .orderBy(asc(classes.displayOrder), asc(sections.name));
  const days = await tx.select().from(attendanceDays).where(and(inArray(attendanceDays.sectionId, sectionIds), eq(attendanceDays.date, today)));
  const dayOf = new Map(days.map((d) => [d.sectionId, d]));
  const out = [];
  for (const s of info) {
    const kind = (await dayKinds(tx, schoolId, today, today, { sectionId: s.id, session: s, settings })).get(today)!;
    const d = dayOf.get(s.id);
    out.push({
      sectionId: s.id,
      label: `${s.short}-${s.name}`,
      day: kind,
      done: d ? { present: d.present, absent: d.absent, late: d.late, leave: d.leave, markedAt: d.markedAt } : null,
    });
  }
  return out;
}

/** Today's status for each child (family home). */
export async function todayForStudents(tx: Tx, schoolId: string, items: { studentId: string; sectionId: string | null }[], today: string) {
  const out = new Map<string, { day: DayInfo | null; status: AttendanceStatus | null; markedAt: Date | null; approvedLeave: boolean }>();
  const settings = await getSettings(tx, schoolId);
  for (const it of items) {
    if (!it.sectionId) {
      out.set(it.studentId, { day: null, status: null, markedAt: null, approvedLeave: false });
      continue;
    }
    const section = await sectionInfo(tx, schoolId, it.sectionId);
    const day = (await dayKinds(tx, schoolId, today, today, { sectionId: it.sectionId, session: section.session, settings })).get(today)!;
    const [taken] = await tx.select({ markedAt: attendanceDays.markedAt }).from(attendanceDays).where(and(eq(attendanceDays.sectionId, it.sectionId), eq(attendanceDays.date, today)));
    const [r] = await tx.select().from(attendanceRecords).where(and(eq(attendanceRecords.studentId, it.studentId), eq(attendanceRecords.date, today)));
    out.set(it.studentId, {
      day,
      status: taken ? (r?.status ?? null) : r?.source === "leave" ? "leave" : null,
      markedAt: taken?.markedAt ?? null,
      approvedLeave: r?.source === "leave",
    });
  }
  return out;
}
