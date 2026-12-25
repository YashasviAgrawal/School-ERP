import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  ActOnRequest,
  type CertificateLink,
  CERTIFICATE_LABEL,
  CORRECTION_FIELD_LABEL,
  type CommentOnRequest,
  type CorrectionField,
  LEAVE_BACK_DAYS,
  MAX_LEAVE_DAYS,
  type MyRequests,
  OPEN_REQUEST,
  REQUEST_CLOSERS,
  REQUEST_KINDS,
  REQUEST_KIND_INFO,
  REQUEST_STATUS_LABEL,
  RaiseRequest,
  type RequestComment,
  type RequestDetail,
  type RequestKind,
  type RequestList,
  RequestQuery,
  type RequestSettings,
  type RequestStatus,
  type RequestView,
  correctionValueError,
  leaveDaysLabel,
  sectionLabel,
} from "@erp/contracts";
import type { Prisma } from "@erp/db";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { AttendanceService, shortDay } from "../attendance/attendance.service";
import { can, scopeOf } from "../auth/access";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { processor } from "../jobs/processors";
import { FILE_STORE, type FileStore } from "../files/store";
import { type InboxItem, NotifyService } from "../notify/notify.service";
import { listWorkbook } from "../people/excel";
import { type SchoolCalendar, addDays, loadCalendar } from "../timetable/calendar";
import { myStudent } from "../timetable/family";

/** Every 15 minutes: remind whoever handles a request that has waited past the school's limit. */
export const REQUEST_REMINDERS_JOB = "request-reminders";

const include = {
  student: { select: { id: true, name: true, admissionNo: true } },
  section: { select: { id: true, name: true, classId: true, class: { select: { name: true } } } },
  comments: { orderBy: { createdAt: "desc" as const }, take: 1 },
  issued: { select: { id: true, kind: true, number: true, status: true, cancelledAt: true } },
} satisfies Prisma.ParentRequestInclude;
type Row = Prisma.ParentRequestGetPayload<{ include: typeof include }>;

/** What the reader can do, worked out once per call. */
type Viewer =
  | { side: "school"; scope: "all" | "assigned"; mine: Set<string>; correct: boolean; schoolId: string; membershipId: string }
  | { side: "family"; userId: string };

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
const kindLabel = (k: RequestKind) => REQUEST_KIND_INFO[k].label;
/** "leave application", "certificate request", … as a sentence needs it. */
const kindWords = (k: RequestKind) =>
  ({ leave: "leave application", meeting: "meeting request", query: "question", certificate: "certificate request", profile: "correction request" })[k];
/** How a closed request is said: "A question can't be approved." */
const CLOSED_AS = { approve: "approved", reject: "declined", resolve: "marked done" } as const;
const OFFICE = "The office";

/** "13 Mar 2014" */
const fullDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
/** "Fri, 26 Dec, 10:30 am" in the school's time zone. */
const meetingWords = (at: Date, tz: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).format(
    at,
  );

/**
 * Parent requests: a parent raises one for a child from the app; leave,
 * meetings and questions go to the child's class teacher, certificates and
 * corrections to the office. The handler moves it to In review and then
 * approves, rejects or resolves it, with a thread of comments; the parent
 * hears of every change. Approved leave is written into attendance, and an
 * approved correction into the child's profile. A request still open after
 * the school's limit reminds its handler once.
 */
@Injectable()
export class RequestsService implements OnModuleInit {
  private readonly log = new Logger("Requests");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly notify: NotifyService,
    private readonly attendance: AttendanceService,
  ) {}

  onModuleInit() {
    processor("platform", REQUEST_REMINDERS_JOB, () => this.sendReminders());
  }

  /** The app's routes are a parent's: a student's own sign-in is refused, and staff find nothing there. */
  private familyOnly(c: SchoolCtx, what: "Student" | "Request") {
    if (c.who.audience === "student") throw Errors.forbidden("raise requests (parents raise them for their children)");
    if (c.who.audience !== "parent") throw Errors.notFound(what);
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    if (!c.who.modules.includes("requests")) throw Errors.moduleOff("Parent requests");
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  // -------------------------------------------------------------------------
  // Who sees and handles what
  // -------------------------------------------------------------------------

  /** The sections someone is class teacher of this year. */
  private async classTeacherOf(tx: Tx, schoolId: string, membershipId: string, sessionId: string) {
    const rows = await tx.teacherAssignment.findMany({
      where: { schoolId, membershipId, kind: "class_teacher", section: { class: { sessionId } } },
      select: { sectionId: true },
    });
    return new Set(rows.map((r) => r.sectionId));
  }

  private async viewer(tx: Tx, c: SchoolCtx, sessionId: string): Promise<Viewer> {
    if (c.who.audience === "parent") return { side: "family", userId: c.who.userId };
    const scope = scopeOf(c.who, "requests.handle");
    if (!scope || c.who.audience !== "staff") throw Errors.forbidden("act on parents' requests");
    const mine = scope === "assigned" ? await this.classTeacherOf(tx, c.who.schoolId, c.who.membershipId, sessionId) : new Set<string>();
    return { side: "school", scope, mine, correct: can(c.who, "students.manage"), schoolId: c.who.schoolId, membershipId: c.who.membershipId };
  }

  /** The requests a member of staff can see: everything, or their class-teacher sections' requests that went to them. */
  private staffWhere(v: Extract<Viewer, { side: "school" }>): Prisma.ParentRequestWhereInput {
    return v.scope === "all" ? { schoolId: v.schoolId } : { schoolId: v.schoolId, routedTo: "class_teacher", sectionId: { in: [...v.mine] } };
  }

  private familyWhere(schoolId: string, userId: string): Prisma.ParentRequestWhereInput {
    return { schoolId, student: { guardians: { some: { userId } } } };
  }

  private allowed(
    v: Viewer,
    r: { kind: RequestKind; status: RequestStatus; routedTo: string; sectionId: string; raisedById: string | null },
  ): RequestView["can"] {
    const open = OPEN_REQUEST.includes(r.status);
    if (v.side === "family") {
      return { review: false, approve: false, reject: false, resolve: false, comment: open, withdraw: open && r.raisedById === v.userId };
    }
    const acts = open && (v.scope === "all" || (r.routedTo === "class_teacher" && v.mine.has(r.sectionId)));
    const closers = REQUEST_CLOSERS[r.kind];
    return {
      review: acts && r.status === "submitted",
      // a correction changes the child's record: only someone who may edit students approves it
      approve: acts && closers.includes("approve") && (r.kind !== "profile" || v.correct),
      reject: acts && closers.includes("reject"),
      resolve: acts && closers.includes("resolve"),
      comment: acts,
      withdraw: false,
    };
  }

  /** Each section's class teacher this year, by section. */
  private async classTeachers(tx: Tx, schoolId: string, sectionIds: string[]) {
    const rows = await tx.teacherAssignment.findMany({
      where: { schoolId, kind: "class_teacher", sectionId: { in: [...new Set(sectionIds)] } },
      select: { sectionId: true, membership: { select: { userId: true, status: true, user: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    const out = new Map<string, { userId: string; name: string }>();
    for (const r of rows)
      if (!out.has(r.sectionId) && r.membership.status === "active") out.set(r.sectionId, { userId: r.membership.userId, name: r.membership.user.name });
    return out;
  }

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  private entry(r: {
    id: string;
    authorName: string;
    fromSchool: boolean;
    body: string | null;
    status: RequestStatus | null;
    createdAt: Date;
  }): RequestComment {
    return { id: r.id, who: r.authorName, fromSchool: r.fromSchool, body: r.body, status: r.status, at: r.createdAt.toISOString() };
  }

  /** The school days a leave covers: holidays, Sundays and other days off left out. */
  private leaveDays(cal: SchoolCalendar | null, classId: string, from: string, to: string) {
    if (!cal) return null;
    let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const s = cal.state(classId, d).state;
      if (s === "open" || s === "future") n += 1;
    }
    return n;
  }

  /** What a correction's field reads on the child's record now. */
  private async currentValue(tx: Tx, schoolId: string, studentId: string, field: CorrectionField | null) {
    if (!field || field === "other") return null;
    const s = await tx.student.findFirst({
      where: { id: studentId, schoolId },
      select: { name: true, dateOfBirth: true, gender: true, bloodGroup: true, address: true },
    });
    if (!s) return null;
    if (field === "dateOfBirth") return isoDay(s.dateOfBirth);
    return s[field];
  }

  private async views(tx: Tx, v: Viewer, rows: Row[], cal: SchoolCalendar | null, remindHours: number | null): Promise<RequestView[]> {
    if (!rows.length) return [];
    const teachers = await this.classTeachers(
      tx,
      rows[0]!.schoolId,
      rows.filter((r) => r.routedTo === "class_teacher").map((r) => r.sectionId),
    );
    const now = Date.now();
    return rows.map((r) => {
      const from = isoDay(r.fromDate);
      const to = isoDay(r.toDate);
      const open = OPEN_REQUEST.includes(r.status);
      return {
        id: r.id,
        kind: r.kind,
        status: r.status,
        student: { id: r.student.id, name: r.student.name, admissionNo: r.student.admissionNo, section: sectionLabel(r.section.class.name, r.section.name) },
        routedTo: r.routedTo,
        handler: r.routedTo === "class_teacher" ? (teachers.get(r.sectionId)?.name ?? OFFICE) : OFFICE,
        raisedBy: r.raisedByName,
        raisedAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        details: r.details,
        from,
        to,
        days: r.kind === "leave" && from && to ? this.leaveDays(cal && cal.session.id === r.sessionId ? cal : null, r.section.classId, from, to) : null,
        field: (r.field as CorrectionField | null) ?? null,
        value: r.value,
        current: null,
        certificate: r.certificate,
        issued: r.issued
          ? {
              id: r.issued.id,
              kind: r.issued.kind,
              number: r.issued.number,
              state: r.issued.cancelledAt ? "cancelled" : r.issued.status === "ready" ? "ready" : r.issued.status === "failed" ? "failed" : "making",
            }
          : null,
        meetingAt: r.meetingAt?.toISOString() ?? null,
        decidedBy: r.decidedByName,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        overdue: v.side === "school" && open && remindHours !== null && now - r.createdAt.getTime() > remindHours * 3600_000,
        last: r.comments[0] ? this.entry(r.comments[0]) : null,
        can: this.allowed(v, r),
      };
    });
  }

  private async settingsOf(tx: Tx, schoolId: string) {
    const s = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { requestKinds: true, requestRemind: true, timezone: true } });
    const kinds = REQUEST_KINDS.filter((k) => s.requestKinds.includes(k));
    return { kinds, remindAfterHours: s.requestRemind, timezone: s.timezone };
  }

  /** The requests a member of staff can act on: open ones oldest first, the rest newest first. */
  /** The list as an Excel sheet: the same filters, every page (up to 5,000), one row per request. */
  async export(c: SchoolCtx, q: Omit<z.output<typeof RequestQuery>, "cursor" | "limit">) {
    const list = await this.list(c, { ...q, limit: 5000 });
    const school = await this.db.school(c.who.schoolId, (tx) =>
      tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }),
    );
    const what = (r: RequestView) =>
      r.kind === "profile" && r.field ? `${CORRECTION_FIELD_LABEL[r.field]}: ${r.value ?? ""}${r.details ? `. ${r.details}` : ""}` : r.details;
    const data = await listWorkbook({
      sheet: "Parent requests",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "Raised", width: 18, type: "datetime" },
        { header: "Request", width: 20 },
        { header: "Student", width: 22 },
        { header: "Admission no.", width: 14 },
        { header: "Section", width: 9 },
        { header: "Raised by", width: 20 },
        { header: "Details", width: 48 },
        { header: "From", width: 12, type: "date" },
        { header: "To", width: 12, type: "date" },
        { header: "School days", width: 11, type: "number" },
        { header: "Meeting", width: 18, type: "datetime" },
        { header: "Status", width: 11 },
        { header: "With", width: 18 },
        { header: "Decided by", width: 18 },
        { header: "Decided", width: 18, type: "datetime" },
        { header: "Last reply", width: 40 },
        { header: "Overdue", width: 9 },
      ],
      rows: list.items.map((r) => [
        r.raisedAt,
        REQUEST_KIND_INFO[r.kind].label,
        r.student.name,
        r.student.admissionNo,
        r.student.section,
        r.raisedBy,
        what(r),
        r.from,
        r.to,
        r.days,
        r.meetingAt,
        REQUEST_STATUS_LABEL[r.status],
        r.handler,
        r.decidedBy,
        r.decidedAt,
        r.last?.body ?? null,
        r.overdue ? "Yes" : null,
      ]),
      note: `${list.items.length} ${list.items.length === 1 ? "request" : "requests"}: ${q.status === "open" ? "still open" : q.status === "closed" ? "closed" : "open and closed"}${q.kind ? `, ${REQUEST_KIND_INFO[q.kind].label.toLowerCase()}` : ""}${q.q ? `, matching "${q.q}"` : ""}.`,
    });
    return { data, fileName: "Parent requests.xlsx" };
  }

  list(c: SchoolCtx, q: z.output<typeof RequestQuery>): Promise<RequestList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const v = await this.viewer(tx, c, cal.session.id);
      if (v.side !== "school") throw Errors.forbidden("see the school's requests");
      const settings = await this.settingsOf(tx, schoolId);
      const scope = this.staffWhere(v);
      const where: Prisma.ParentRequestWhereInput = {
        ...scope,
        ...(q.status === "open" ? { status: { in: OPEN_REQUEST } } : q.status === "closed" ? { status: { notIn: OPEN_REQUEST } } : {}),
        ...(q.kind ? { kind: q.kind } : {}),
        ...(q.sectionId ? { AND: [{ sectionId: q.sectionId }] } : {}),
        ...(q.q
          ? { student: { OR: [{ name: { contains: q.q, mode: "insensitive" as const } }, { admissionNo: { contains: q.q, mode: "insensitive" as const } }] } }
          : {}),
      };
      const skip = Number(q.cursor ?? 0);
      const rows = await tx.parentRequest.findMany({
        where,
        include,
        orderBy: q.status === "open" ? [{ createdAt: "asc" }] : [{ updatedAt: "desc" }],
        skip,
        take: q.limit + 1,
      });
      const more = rows.length > q.limit;
      const page = rows.slice(0, q.limit);
      // what this person can act on: for a teacher, only their class-teacher sections' open requests
      const openWhere = { ...scope, status: { in: OPEN_REQUEST } };
      const [open, overdue] = await Promise.all([
        tx.parentRequest.count({ where: openWhere }),
        settings.remindAfterHours === null
          ? 0
          : tx.parentRequest.count({ where: { ...openWhere, createdAt: { lt: new Date(Date.now() - settings.remindAfterHours * 3600_000) } } }),
      ]);
      return {
        items: await this.views(tx, v, page, cal, settings.remindAfterHours),
        nextCursor: more ? String(skip + q.limit) : null,
        counts: { open, overdue },
      };
    });
  }

  private async find(tx: Tx, c: SchoolCtx, v: Viewer, id: string): Promise<Row> {
    if (!UUID.test(id)) throw Errors.notFound("Request");
    const where = v.side === "school" ? this.staffWhere(v) : this.familyWhere(c.who.schoolId, v.userId);
    const r = await tx.parentRequest.findFirst({ where: { ...where, id }, include });
    if (!r) throw Errors.notFound("Request");
    return r;
  }

  private async detailIn(tx: Tx, c: SchoolCtx, v: Viewer, id: string): Promise<RequestDetail> {
    const schoolId = c.who.schoolId;
    const r = await this.find(tx, c, v, id);
    const cal = await loadCalendar(tx, schoolId);
    const settings = await this.settingsOf(tx, schoolId);
    const [view] = await this.views(tx, v, [r], cal, settings.remindAfterHours);
    const thread = await tx.requestComment.findMany({ where: { schoolId, requestId: r.id }, orderBy: { createdAt: "asc" } });
    const current = v.side === "school" && r.kind === "profile" ? await this.currentValue(tx, schoolId, r.studentId, r.field as CorrectionField) : null;
    return { ...view!, current, thread: thread.map((t) => this.entry(t)) };
  }

  /** One request with its thread: from the app (family) or the panel (school). */
  detail(c: SchoolCtx, id: string, side: "family" | "school"): Promise<RequestDetail> {
    if (side === "family") this.familyOnly(c, "Request");
    return this.run(c, async (tx) => {
      const session = await currentSession(tx, c.who.schoolId);
      return this.detailIn(tx, c, await this.viewer(tx, c, session.id), id);
    });
  }

  /** The certificate the office issued for a family's request: a five-minute link to its PDF (not once the school has cancelled it). */
  async certificateLink(c: SchoolCtx, id: string): Promise<CertificateLink> {
    this.familyOnly(c, "Request");
    const file = await this.run(c, async (tx) => {
      const r = await this.find(tx, c, { side: "family", userId: c.who.userId }, id);
      if (!r.issued) throw Errors.notFound("Certificate");
      if (r.issued.cancelledAt) throw Errors.conflict("CERTIFICATE_CANCELLED", "The school cancelled this certificate. Ask the office about a new one.");
      if (r.issued.status !== "ready") throw Errors.conflict("CERTIFICATE_NOT_READY", "The certificate is still being made. Try again in a minute.");
      const cert = await tx.certificate.findFirstOrThrow({ where: { id: r.issued.id, schoolId: c.who.schoolId }, select: { fileId: true } });
      return cert.fileId ? tx.file.findFirst({ where: { id: cert.fileId, schoolId: c.who.schoolId, deletedAt: null } }) : null;
    });
    if (!file) throw Errors.conflict("CERTIFICATE_NOT_READY", "The certificate is still being made. Try again in a minute.");
    const seconds = 5 * 60;
    const url = await this.store.signDownload(file.key, { fileName: file.name, inline: true, expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  /** A family's requests for one child, newest first, and the kinds the school takes. */
  mine(c: SchoolCtx, studentId?: string): Promise<MyRequests> {
    this.familyOnly(c, "Student");
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const cal = await loadCalendar(tx, schoolId);
      const child = await myStudent(tx, c, cal.session.id, studentId);
      const settings = await this.settingsOf(tx, schoolId);
      const rows = await tx.parentRequest.findMany({
        where: { ...this.familyWhere(schoolId, c.who.userId), studentId: child.id },
        include,
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      const teacher = child.section ? (await this.classTeachers(tx, schoolId, [child.section.id])).get(child.section.id) : undefined;
      return {
        student: { id: child.id, name: child.name, section: child.section?.label ?? null },
        kinds: child.section ? settings.kinds : [],
        classTeacher: teacher?.name ?? null,
        items: await this.views(tx, { side: "family", userId: c.who.userId }, rows, cal, null),
      };
    });
  }

  // -------------------------------------------------------------------------
  // Raising
  // -------------------------------------------------------------------------

  raise(c: SchoolCtx, input: z.output<typeof RaiseRequest>): Promise<RequestDetail> {
    this.familyOnly(c, "Student");
    let queued: { ids: string[] } | null = null;
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const v: Viewer = { side: "family", userId: c.who.userId };
      if (input.clientKey) {
        const again = await tx.parentRequest.findFirst({ where: { schoolId, raisedById: c.who.userId, clientKey: input.clientKey }, select: { id: true } });
        if (again) return this.detailIn(tx, c, v, again.id);
      }
      const settings = await this.settingsOf(tx, schoolId);
      if (!settings.kinds.includes(input.kind))
        throw Errors.validation(`The school doesn't take ${kindWords(input.kind)}s in the app. Please contact the office.`);
      const cal = await loadCalendar(tx, schoolId);
      const child = await myStudent(tx, c, cal.session.id, input.studentId);
      if (!child.section) throw Errors.validation(`${firstName(child.name)} isn't in a class this year, so the school can't take requests for them yet.`);

      const data: Prisma.ParentRequestUncheckedCreateInput = {
        schoolId,
        sessionId: cal.session.id,
        studentId: child.id,
        sectionId: child.section.id,
        kind: input.kind,
        routedTo: REQUEST_KIND_INFO[input.kind].route,
        raisedById: c.who.userId,
        raisedByName: "",
        clientKey: input.clientKey ?? null,
        details: input.details,
      };
      if (input.kind === "leave") {
        const { from, to } = input;
        if (from > to) throw Errors.validation("The last day of leave can't be before the first.");
        if (from < addDays(cal.today, -LEAVE_BACK_DAYS)) throw Errors.validation(`Leave can start at most ${LEAVE_BACK_DAYS} days ago.`);
        if (from < cal.startsOn || to > cal.endsOn) throw Errors.validation(`Pick days in the ${cal.session.name} academic year.`);
        if (to > addDays(from, MAX_LEAVE_DAYS - 1)) throw Errors.validation(`One application covers up to ${MAX_LEAVE_DAYS} days. Send another for the rest.`);
        if (!this.leaveDays(cal, child.section.classId, from, to)) throw Errors.validation("Those days are all holidays or days off.");
        const clash = await tx.parentRequest.findFirst({
          where: {
            schoolId,
            studentId: child.id,
            kind: "leave",
            status: { in: [...OPEN_REQUEST, "approved"] },
            fromDate: { lte: dayDate(to)! },
            toDate: { gte: dayDate(from)! },
          },
          select: { fromDate: true, toDate: true, status: true },
        });
        if (clash) {
          throw Errors.conflict(
            "LEAVE_OVERLAPS",
            `There is already a leave application for ${shortDay(isoDay(clash.fromDate)!)} to ${shortDay(isoDay(clash.toDate)!)} (${REQUEST_STATUS_LABEL[clash.status].toLowerCase()}).`,
          );
        }
        data.fromDate = dayDate(from);
        data.toDate = dayDate(to);
      } else if (input.kind === "certificate") {
        data.certificate = input.certificate;
      } else if (input.kind === "profile") {
        const problem = correctionValueError(input.field, input.value);
        if (problem) throw Errors.validation(problem);
        data.field = input.field;
        data.value = input.value.trim();
      }

      const teacher = data.routedTo === "class_teacher" ? (await this.classTeachers(tx, schoolId, [child.section.id])).get(child.section.id) : undefined;
      // a section with no class teacher: the office takes it
      if (data.routedTo === "class_teacher" && !teacher) data.routedTo = "office";
      const me = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      data.raisedByName = me.name;
      const r = await tx.parentRequest.create({ data });
      await tx.requestComment.create({
        data: { schoolId, requestId: r.id, authorId: c.who.userId, authorName: me.name, fromSchool: false, status: "submitted" },
      });

      const who = `${child.name} (${child.section.label})`;
      const handlers = teacher ? [teacher.userId] : await this.office(tx, schoolId, input.kind);
      const title = `${kindLabel(input.kind)}: ${who}`;
      const body = this.summary(input.kind, {
        from: isoDay(data.fromDate as Date | null),
        to: isoDay(data.toDate as Date | null),
        details: input.details,
        certificate: data.certificate ?? null,
        field: (data.field as CorrectionField) ?? null,
        value: data.value ?? null,
      });
      queued = { ids: await this.notify.inbox(tx, schoolId, this.messages(handlers, title, body, r.id, child.id)) };
      return this.detailIn(tx, c, v, r.id);
    }).then(async (view) => {
      if (queued?.ids.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queued.ids, kind: "notice" });
      return view;
    });
  }

  /** One line about a request, for a notification. */
  private summary(
    kind: RequestKind,
    r: { from: string | null; to: string | null; details: string; certificate: string | null; field: CorrectionField | null; value: string | null },
  ) {
    const clip = (s: string) => (s.length > 140 ? `${s.slice(0, 137)}…` : s);
    if (kind === "leave" && r.from && r.to) return clip(`${r.from === r.to ? shortDay(r.from) : `${shortDay(r.from)} to ${shortDay(r.to)}`}: ${r.details}`);
    if (kind === "certificate" && r.certificate) return clip(`${CERTIFICATE_LABEL[r.certificate as keyof typeof CERTIFICATE_LABEL]}: ${r.details}`);
    if (kind === "profile" && r.field) return clip(`${CORRECTION_FIELD_LABEL[r.field]} should be: ${r.value ?? ""}`);
    return clip(r.details);
  }

  private messages(userIds: string[], title: string, body: string, requestId: string, studentId: string): InboxItem[] {
    return [...new Set(userIds)].map((userId) => ({ userId, category: "requests", title, body, data: { requestId, studentId } }));
  }

  /** The office people who deal with a kind of request: everyone with every request, and for certificates and corrections the right to do them. */
  private async office(tx: Tx, schoolId: string, kind: RequestKind) {
    const extra = kind === "certificate" ? "certificates.issue" : kind === "profile" ? "students.manage" : null;
    const rows = await tx.membership.findMany({
      where: {
        schoolId,
        status: "active",
        user: { active: true },
        role: {
          audience: "staff",
          AND: [
            { permissions: { some: { permission: "requests.handle", scope: "all" } } },
            ...(extra ? [{ permissions: { some: { permission: extra } } }] : []),
          ],
        },
      },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  // -------------------------------------------------------------------------
  // Acting on a request
  // -------------------------------------------------------------------------

  act(c: SchoolCtx, id: string, input: z.output<typeof ActOnRequest>): Promise<RequestDetail> {
    let queued: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const v = await this.viewer(tx, c, session.id);
      if (v.side !== "school") throw Errors.forbidden("act on requests");
      const r = await this.find(tx, c, v, id);
      // two people at once: the second waits here, then sees the first's decision
      await tx.$queryRaw`select id from requests where id = ${r.id}::uuid and school_id = ${schoolId}::uuid for update`;
      const fresh = await tx.parentRequest.findUniqueOrThrow({ where: { id: r.id }, include });
      if (!OPEN_REQUEST.includes(fresh.status)) {
        throw Errors.conflict("REQUEST_CLOSED", `This ${kindWords(fresh.kind)} is already ${REQUEST_STATUS_LABEL[fresh.status].toLowerCase()}.`);
      }
      const allowed = this.allowed(v, fresh);
      if (!allowed[input.action]) {
        if (input.action === "review") throw Errors.conflict("REQUEST_IN_REVIEW", "It is already in review.");
        if (input.action === "approve" && fresh.kind === "profile" && !v.correct) {
          throw Errors.forbidden("change a student's profile (ask someone who can edit students to approve it)");
        }
        if (!(REQUEST_CLOSERS[fresh.kind] as string[]).includes(input.action)) {
          throw Errors.validation(`A ${kindWords(fresh.kind)} can't be ${CLOSED_AS[input.action as keyof typeof CLOSED_AS]}.`);
        }
        throw Errors.forbidden("act on this request");
      }
      const me = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const settings = await this.settingsOf(tx, schoolId);
      const child = firstName(fresh.student.name);
      const who = `${fresh.student.name} (${sectionLabel(fresh.section.class.name, fresh.section.name)})`;
      const status: RequestStatus =
        input.action === "review" ? "in_review" : input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "resolved";
      const note = input.note?.trim() || null;
      const approval = input.action === "approve" ? input : null;
      const update: Prisma.ParentRequestUpdateInput = { status };
      let line: string;
      let title: string;
      const audit: Record<string, unknown> = { status: REQUEST_STATUS_LABEL[status] };

      if (status === "in_review") {
        title = `${child}'s ${kindWords(fresh.kind)} is in review`;
        line = note ?? `${me.name} is looking at it.`;
      } else {
        update.decidedByName = me.name;
        update.decidedAt = new Date();
        if (status === "approved" && fresh.kind === "leave") {
          const from = isoDay(fresh.fromDate)!;
          const to = isoDay(fresh.toDate)!;
          const changed = await this.attendance.applyLeave(tx, schoolId, { studentId: fresh.studentId, from, to, reason: fresh.details, requestId: fresh.id });
          const cal = await loadCalendar(tx, schoolId);
          const days = this.leaveDays(cal.session.id === fresh.sessionId ? cal : null, fresh.section.classId, from, to);
          title = `Leave approved for ${child}`;
          const span = from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;
          const when = days !== null ? `${span} (${leaveDaysLabel(days)}).` : `${span}.`;
          line = note ? `${when} ${note}` : when;
          audit.from = from;
          audit.to = to;
          if (changed.length) audit.absentToLeave = changed.map(shortDay).join(", ");
        } else if (status === "approved" && fresh.kind === "meeting") {
          if (!approval?.meetingAt) throw Errors.validation("Say when the parent should come.");
          const at = new Date(approval.meetingAt);
          if (at.getTime() < Date.now() - 3600_000) throw Errors.validation("Pick a time that hasn't passed.");
          update.meetingAt = at;
          const when = meetingWords(at, settings.timezone);
          title = `Meeting with ${me.name}: ${when}`;
          line = note ?? `About ${child}. Please come to the school at this time.`;
          audit.meetingAt = when;
        } else if (status === "approved" && fresh.kind === "profile") {
          const field = fresh.field as CorrectionField;
          const value = (approval?.value?.trim() || fresh.value || "").trim();
          if (field !== "other") {
            const problem = correctionValueError(field, value);
            if (problem) throw Errors.validation(problem);
            await this.correct(tx, c, fresh.studentId, field, value);
            update.value = value;
          }
          title = field === "other" ? `${child}'s profile is corrected` : `${child}'s ${CORRECTION_FIELD_LABEL[field].toLowerCase()} is corrected`;
          const shown = field === "dateOfBirth" ? fullDate(value) : value;
          line = note ?? (field === "other" || field === "gender" ? "The school has updated the record." : `It now reads: ${shown}.`);
          audit.field = CORRECTION_FIELD_LABEL[field];
          if (field !== "other") audit.value = value;
        } else if (status === "rejected") {
          title = `${child}'s ${kindWords(fresh.kind)} wasn't approved`;
          line = note!;
        } else {
          title = fresh.kind === "query" ? `${child}'s ${kindWords(fresh.kind)} is answered` : `${child}'s ${kindWords(fresh.kind)} is done`;
          line = note ?? (fresh.kind === "certificate" ? "The certificate is ready at the office." : "The school has dealt with it.");
        }
        if (note) audit.note = note;
        await auditBy(tx, c, {
          action: `request.${input.action}`,
          entity: "request",
          entityId: fresh.id,
          subject: `${kindLabel(fresh.kind)} for ${who}`,
          before: { status: REQUEST_STATUS_LABEL[fresh.status] },
          after: audit,
        });
      }
      await tx.parentRequest.update({ where: { id: fresh.id }, data: update });
      await tx.requestComment.create({
        data: { schoolId, requestId: fresh.id, authorId: c.who.userId, authorName: me.name, fromSchool: true, body: note, status },
      });
      if (fresh.raisedById) queued = await this.notify.inbox(tx, schoolId, this.messages([fresh.raisedById], title, line, fresh.id, fresh.studentId));
      return this.detailIn(tx, c, v, fresh.id);
    }).then(async (view) => {
      if (queued.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queued, kind: "notice" });
      return view;
    });
  }

  /** An approved correction onto the child's record, in the audit log as a profile change. */
  private async correct(tx: Tx, c: SchoolCtx, studentId: string, field: Exclude<CorrectionField, "other">, value: string) {
    const s = await tx.student.findFirstOrThrow({ where: { id: studentId, schoolId: c.who.schoolId } });
    const old = field === "dateOfBirth" ? isoDay(s.dateOfBirth) : s[field];
    if (old === value) return;
    const data: Prisma.StudentUpdateInput =
      field === "dateOfBirth"
        ? { dateOfBirth: dayDate(value) }
        : field === "gender"
          ? { gender: value as "male" | "female" | "other" }
          : field === "bloodGroup"
            ? { bloodGroup: value }
            : field === "name"
              ? { name: value }
              : { address: value };
    await tx.student.update({ where: { id: s.id }, data });
    await auditBy(tx, c, {
      action: "student.update",
      entity: "student",
      entityId: s.id,
      subject: field === "name" ? value : s.name,
      before: { [field]: old },
      after: { [field]: value, via: "Parent's correction request" },
    });
  }

  // -------------------------------------------------------------------------
  // The thread, and taking a request back
  // -------------------------------------------------------------------------

  comment(c: SchoolCtx, id: string, input: CommentOnRequest, side: "family" | "school"): Promise<RequestDetail> {
    if (side === "family") this.familyOnly(c, "Request");
    let queued: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const v = await this.viewer(tx, c, session.id);
      const r = await this.find(tx, c, v, id);
      if (!this.allowed(v, r).comment) {
        if (!OPEN_REQUEST.includes(r.status)) throw Errors.conflict("REQUEST_CLOSED", `This ${kindWords(r.kind)} is closed. Raise a new one if you need to.`);
        throw Errors.forbidden("write on this request");
      }
      const me = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const fromSchool = v.side === "school";
      // the school's first reply means someone is on it
      const moves = fromSchool && r.status === "submitted";
      if (moves) await tx.parentRequest.update({ where: { id: r.id }, data: { status: "in_review" } });
      else await tx.parentRequest.update({ where: { id: r.id }, data: { updatedAt: new Date() } });
      await tx.requestComment.create({
        data: { schoolId, requestId: r.id, authorId: c.who.userId, authorName: me.name, fromSchool, body: input.body, status: moves ? "in_review" : null },
      });
      const child = firstName(r.student.name);
      if (fromSchool) {
        if (r.raisedById)
          queued = await this.notify.inbox(
            tx,
            schoolId,
            this.messages([r.raisedById], `${me.name} replied about ${child}'s ${kindWords(r.kind)}`, input.body, r.id, r.studentId),
          );
      } else {
        const to = await this.handlersOf(tx, r);
        queued = await this.notify.inbox(
          tx,
          schoolId,
          this.messages(to, `${me.name} wrote about ${child}'s ${kindWords(r.kind)}`, input.body, r.id, r.studentId),
        );
      }
      return this.detailIn(tx, c, v, r.id);
    }).then(async (view) => {
      if (queued.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queued, kind: "notice" });
      return view;
    });
  }

  /** Who is handling a request now: the section's class teacher, or the office. */
  private async handlersOf(tx: Tx, r: { schoolId: string; routedTo: string; sectionId: string; kind: RequestKind }) {
    if (r.routedTo === "class_teacher") {
      const t = (await this.classTeachers(tx, r.schoolId, [r.sectionId])).get(r.sectionId);
      if (t) return [t.userId];
    }
    return this.office(tx, r.schoolId, r.kind);
  }

  withdraw(c: SchoolCtx, id: string): Promise<RequestDetail> {
    this.familyOnly(c, "Request");
    let queued: string[] = [];
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const v: Viewer = { side: "family", userId: c.who.userId };
      const r = await this.find(tx, c, v, id);
      if (!OPEN_REQUEST.includes(r.status))
        throw Errors.conflict("REQUEST_CLOSED", `This ${kindWords(r.kind)} is already ${REQUEST_STATUS_LABEL[r.status].toLowerCase()}.`);
      if (r.raisedById !== c.who.userId) throw Errors.forbidden(`withdraw it (${r.raisedByName} raised it)`);
      await tx.parentRequest.update({ where: { id: r.id }, data: { status: "withdrawn" } });
      await tx.requestComment.create({
        data: { schoolId, requestId: r.id, authorId: c.who.userId, authorName: r.raisedByName, fromSchool: false, status: "withdrawn" },
      });
      const to = await this.handlersOf(tx, r);
      queued = await this.notify.inbox(
        tx,
        schoolId,
        this.messages(to, `${r.raisedByName} withdrew ${firstName(r.student.name)}'s ${kindWords(r.kind)}`, "No need to act on it.", r.id, r.studentId),
      );
      return this.detailIn(tx, c, v, r.id);
    }).then(async (view) => {
      if (queued.length) await this.notify.queue({ schoolId: c.who.schoolId, notificationIds: queued, kind: "notice" });
      return view;
    });
  }

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------

  settings(c: SchoolCtx): Promise<RequestSettings> {
    return this.run(c, async (tx) => {
      const s = await this.settingsOf(tx, c.who.schoolId);
      return { kinds: s.kinds, remindAfterHours: s.remindAfterHours as RequestSettings["remindAfterHours"] };
    });
  }

  saveSettings(c: SchoolCtx, input: RequestSettings): Promise<RequestSettings> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const was = await this.settingsOf(tx, schoolId);
      const kinds = REQUEST_KINDS.filter((k) => input.kinds.includes(k));
      await tx.school.update({ where: { id: schoolId }, data: { requestKinds: kinds, requestRemind: input.remindAfterHours } });
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const off = was.kinds.filter((k) => !kinds.includes(k));
      const on = kinds.filter((k) => !was.kinds.includes(k));
      if (off.length || on.length) {
        before.kinds = was.kinds.map(kindLabel).join(", ");
        after.kinds = kinds.map(kindLabel).join(", ");
      }
      if (was.remindAfterHours !== input.remindAfterHours) {
        before.remindAfterHours = was.remindAfterHours;
        after.remindAfterHours = input.remindAfterHours;
      }
      if (Object.keys(after).length)
        await auditBy(tx, c, { action: "requests.settings", entity: "school", entityId: schoolId, subject: "Parent requests", before, after });
      return { kinds, remindAfterHours: input.remindAfterHours };
    });
  }

  // -------------------------------------------------------------------------
  // Reminders
  // -------------------------------------------------------------------------

  async sendReminders(now = new Date()) {
    const due = await this.report.query<{ school_id: string }>(
      `select distinct r.school_id
         from requests r join schools s on s.id = r.school_id
        where r.status in ('submitted', 'in_review') and r.reminded_at is null
          and s.request_remind_hours is not null and s.status in ('trial', 'active')
          and r.created_at < $1::timestamptz - make_interval(hours => s.request_remind_hours)`,
      [now.toISOString()],
    );
    let sent = 0;
    for (const { school_id } of due) {
      try {
        sent += await this.remindSchool(school_id, now);
      } catch (e) {
        this.log.error(`school ${school_id}: request reminders not sent: ${(e as Error).message}`);
      }
    }
    return { schools: due.length, sent };
  }

  async remindSchool(schoolId: string, now = new Date()): Promise<number> {
    const ids = await this.db.school(schoolId, async (tx) => {
      const s = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { requestRemind: true } });
      if (s.requestRemind === null) return [];
      const claimed = await tx.$queryRaw<{ id: string }[]>`
        update requests set reminded_at = now()
         where school_id = ${schoolId}::uuid and status in ('submitted', 'in_review') and reminded_at is null
           and created_at < ${now}::timestamptz - make_interval(hours => ${s.requestRemind}::int)
        returning id`;
      if (!claimed.length) return [];
      const rows = await tx.parentRequest.findMany({ where: { schoolId, id: { in: claimed.map((r) => r.id) } }, include, orderBy: { createdAt: "asc" } });
      const items: InboxItem[] = [];
      for (const r of rows) {
        const hours = Math.floor((now.getTime() - r.createdAt.getTime()) / 3600_000);
        const waited = hours >= 48 ? `${Math.floor(hours / 24)} days` : `${hours} hours`;
        const to = await this.handlersOf(tx, r);
        items.push(
          ...this.messages(
            to,
            `Waiting ${waited}: ${kindWords(r.kind)} for ${r.student.name} (${sectionLabel(r.section.class.name, r.section.name)})`,
            `${r.raisedByName} is waiting for an answer.`,
            r.id,
            r.studentId,
          ),
        );
      }
      return this.notify.inbox(tx, schoolId, items);
    });
    if (ids.length) await this.notify.queue({ schoolId, notificationIds: ids, kind: "notice" });
    return ids.length;
  }
}
