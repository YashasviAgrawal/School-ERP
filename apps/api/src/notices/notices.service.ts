import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  type AudiencePreview,
  type FileRef,
  type MyNoticeDetail,
  type MyNoticeItem,
  type MyNoticePage,
  NOTICE_STATUS_LABEL,
  NOTICE_TAGS,
  NOTICE_TO_LABEL,
  NOTIFY_CATEGORIES,
  NoticeAudience,
  type NoticeStudentList,
  type NoticeStudentQuery,
  type NoticeDetail,
  type NoticeGroupStats,
  NoticeInput,
  type NoticeListItem,
  type NoticeOptions,
  type NoticePage,
  type NoticeStatus,
  type NoticeTag,
  type NotifyCategory,
  type NotifyPrefs,
  type NotifyPrefsView,
  type NotifySettings,
  type NotifySettingsView,
  type ReceiptPage,
  RegisterDevice,
  type SendNotice,
  audienceLabel,
  excerpt,
  maskPhone,
  sectionLabel,
} from "@erp/contracts";
import { audit } from "@erp/db";
import type { z } from "zod";
import { assignedSectionIds, currentSession } from "../academics/academics.service";
import { can, scopeOf } from "../auth/access";
import { AppClientsService } from "../auth/app-clients";
import { env } from "../config/env";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { FilesService } from "../files/files.service";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { NO_APP, NotifyService, monthStart, notifySettings } from "../notify/notify.service";
import { listWorkbook } from "../people/excel";

export const SCHEDULED_NOTICE_JOB = "send-scheduled";
/** Every minute: scheduled notices whose own job never ran (Redis lost it) still go out. */
export const DUE_NOTICES_JOB = "send-due-notices";

type As = "parent" | "student" | "staff";
type Recipient = { userId: string; as: As; about: string[]; sectionId: string | null };
/** What a sender may address: the whole school (with staff), or families of some sections (null: any section). */
type Scope = { full: boolean; sections: string[] | null };
type Target = { audience: NoticeAudience; label: string; sectionIds: string[] | null; sessionId: string };
type NoticeRow = Awaited<ReturnType<Tx["notice"]["findFirstOrThrow"]>>;
type NoticeBody = z.output<typeof NoticeInput>;
type ReceiptQuery = {
  filter: "all" | "unread" | "read" | "unacknowledged" | "acknowledged";
  group?: As;
  sectionId?: string;
  q?: string;
  cursor?: string;
  limit: number;
};

const DAY = 86_400_000;

@Injectable()
export class NoticesService implements OnModuleInit {
  private readonly log = new Logger("Notices");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly files: FilesService,
    private readonly notify: NotifyService,
    private readonly jobs: JobsService,
    private readonly apps: AppClientsService,
  ) {}

  onModuleInit() {
    processor("notify", SCHEDULED_NOTICE_JOB, (job) => {
      const d = job.data as { schoolId: string; noticeId: string };
      return this.sendScheduled(d.schoolId, d.noticeId);
    });
    processor("platform", DUE_NOTICES_JOB, () => this.sendDue());
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  // -------------------------------------------------------------------------
  // Who may send to whom
  // -------------------------------------------------------------------------

  private async scope(tx: Tx, c: SchoolCtx): Promise<Scope> {
    if (can(c.who, "notices.send_school")) return { full: true, sections: null };
    if (scopeOf(c.who, "notices.send_own") === "all") return { full: false, sections: null };
    return { full: false, sections: await assignedSectionIds(tx, c.who.schoolId, c.who.membershipId) };
  }

  /** The classes, sections and staff roles this sender may pick. */
  options(c: SchoolCtx): Promise<NoticeOptions> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const scope = await this.scope(tx, c);
      const session = await currentSession(tx, schoolId);
      const classes = await tx.schoolClass.findMany({
        where: { schoolId, sessionId: session.id },
        orderBy: { position: "asc" },
        include: { sections: { orderBy: { name: "asc" }, where: scope.sections ? { id: { in: scope.sections } } : undefined } },
      });
      const roles = scope.full
        ? await tx.role.findMany({ where: { schoolId, audience: "staff" }, orderBy: { name: "asc" }, select: { id: true, name: true, color: true } })
        : [];
      return {
        scope: scope.full ? "school" : "own",
        to: scope.full ? ["parents", "students", "staff"] : ["parents", "students"],
        classes: classes
          .filter((k) => k.sections.length)
          .map((k) => ({ id: k.id, name: k.name, sections: k.sections.map((s) => ({ id: s.id, name: s.name, label: sectionLabel(k.name, s.name) })) })),
        roles,
      };
    });
  }

  /** Up to 20 students studying this year whose name or admission number has the words typed, in class order. */
  findStudents(c: SchoolCtx, q: NoticeStudentQuery): Promise<NoticeStudentList> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const session = await currentSession(tx, schoolId);
      const words = q.q.split(/\s+/).filter(Boolean).slice(0, 4);
      const rows = await tx.enrolment.findMany({
        where: {
          schoolId,
          sessionId: session.id,
          status: { not: "left" },
          student: {
            status: "active",
            AND: words.map((w) => ({
              OR: [{ name: { contains: w, mode: "insensitive" as const } }, { admissionNo: { contains: w, mode: "insensitive" as const } }],
            })),
          },
        },
        orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }, { student: { name: "asc" } }],
        take: 20,
        select: { student: { select: { id: true, name: true, admissionNo: true } }, section: { select: { name: true, class: { select: { name: true } } } } },
      });
      return {
        items: rows.map((e) => ({
          id: e.student.id,
          name: e.student.name,
          admissionNo: e.student.admissionNo,
          classLabel: sectionLabel(e.section.class.name, e.section.name),
        })),
      };
    });
  }

  /** Check an audience against the sender's scope and the school, and put it in words. */
  private async target(tx: Tx, schoolId: string, scope: Scope, input: NoticeAudience): Promise<Target> {
    const a: NoticeAudience = {
      to: [...new Set(input.to)],
      classIds: [...new Set(input.classIds)],
      sectionIds: [...new Set(input.sectionIds)],
      roleIds: [...new Set(input.roleIds)],
      studentIds: [...new Set(input.studentIds ?? [])],
    };
    if (!scope.full && a.to.includes("staff")) throw Errors.forbidden("send notices to the staff");
    if (!a.to.includes("staff")) a.roleIds = [];
    const families = a.to.some((t) => t !== "staff");
    if (!families) {
      a.classIds = [];
      a.sectionIds = [];
      a.studentIds = [];
    }
    // chosen students stand in place of classes and sections
    if (a.studentIds.length) {
      a.classIds = [];
      a.sectionIds = [];
    }
    const session = await currentSession(tx, schoolId);
    const names = { classes: [] as string[], sections: [] as string[], roles: [] as string[], students: [] as string[] };
    let sectionIds: string[] | null = null;

    if (a.studentIds.length) {
      if (!scope.full) throw Errors.forbidden("send notices to chosen students");
      if (a.studentIds.some((id) => !UUID.test(id))) throw Errors.notFound("Student");
      // studying this year at this school: a leaver, or another school's child, is not found
      const picked = await tx.enrolment.findMany({
        where: { schoolId, sessionId: session.id, studentId: { in: a.studentIds }, status: { not: "left" }, student: { status: "active" } },
        orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }],
        select: { studentId: true, sectionId: true, student: { select: { name: true } } },
      });
      if (picked.length !== a.studentIds.length) throw Errors.notFound("Student");
      a.studentIds = picked.map((e) => e.studentId);
      names.students = picked.map((e) => e.student.name);
      sectionIds = [...new Set(picked.map((e) => e.sectionId))];
    } else if (families && (a.classIds.length || a.sectionIds.length)) {
      if ([...a.classIds, ...a.sectionIds].some((id) => !UUID.test(id))) throw Errors.notFound("Class");
      const classes = a.classIds.length
        ? await tx.schoolClass.findMany({
            where: { schoolId, sessionId: session.id, id: { in: a.classIds } },
            orderBy: { position: "asc" },
            include: { sections: { select: { id: true } } },
          })
        : [];
      if (classes.length !== a.classIds.length) throw Errors.notFound("Class");
      const sections = a.sectionIds.length
        ? await tx.section.findMany({
            where: { schoolId, id: { in: a.sectionIds }, class: { sessionId: session.id } },
            orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
            include: { class: { select: { id: true, name: true } } },
          })
        : [];
      if (sections.length !== a.sectionIds.length) throw Errors.notFound("Section");
      // a section inside a picked class adds nothing
      const loose = sections.filter((s) => !a.classIds.includes(s.class.id));
      a.sectionIds = loose.map((s) => s.id);
      names.classes = classes.map((k) => k.name);
      names.sections = loose.map((s) => sectionLabel(s.class.name, s.name));
      sectionIds = [...classes.flatMap((k) => k.sections.map((s) => s.id)), ...loose.map((s) => s.id)];
      if (scope.sections && sectionIds.some((id) => !scope.sections!.includes(id))) throw Errors.forbidden("send notices to classes you don't teach");
    } else if (families && scope.sections) {
      // "my classes": every section this teacher teaches
      if (!scope.sections.length) throw Errors.forbidden("send notices: you have no classes this year");
      const mine = await tx.section.findMany({
        where: { schoolId, id: { in: scope.sections } },
        orderBy: [{ class: { position: "asc" } }, { name: "asc" }],
        include: { class: { select: { name: true } } },
      });
      sectionIds = mine.map((s) => s.id);
      names.sections = mine.map((s) => sectionLabel(s.class.name, s.name));
    }

    if (a.roleIds.length) {
      if (a.roleIds.some((id) => !UUID.test(id))) throw Errors.notFound("Role");
      const roles = await tx.role.findMany({ where: { schoolId, id: { in: a.roleIds }, audience: "staff" }, orderBy: { name: "asc" } });
      if (roles.length !== a.roleIds.length) throw Errors.notFound("Role");
      names.roles = roles.map((r) => r.name);
    }
    return { audience: a, label: audienceLabel(a, names), sectionIds, sessionId: session.id };
  }

  /** Everyone a notice reaches, once each, with whose notice it is. Only people whose access works now. */
  private async recipients(tx: Tx, schoolId: string, t: Target): Promise<Recipient[]> {
    const out = new Map<string, Recipient>();
    const add = (userId: string, as: As, about: string | null, sectionId: string | null) => {
      const r = out.get(userId);
      if (!r) out.set(userId, { userId, as, about: about ? [about] : [], sectionId });
      else if (about && r.as === as && !r.about.includes(about)) r.about.push(about);
    };
    const { to } = t.audience;
    if (to.includes("parents") || to.includes("students")) {
      const enrolments = await tx.enrolment.findMany({
        where: {
          schoolId,
          sessionId: t.sessionId,
          status: { not: "left" },
          student: { status: "active" },
          ...(t.sectionIds ? { sectionId: { in: t.sectionIds } } : {}),
          ...(t.audience.studentIds.length ? { studentId: { in: t.audience.studentIds } } : {}),
        },
        orderBy: [{ section: { class: { position: "asc" } } }, { section: { name: "asc" } }, { rollNo: "asc" }],
        select: {
          sectionId: true,
          section: { select: { name: true, class: { select: { name: true } } } },
          student: { select: { name: true, admissionNo: true, guardians: { select: { userId: true }, orderBy: { primary: "desc" } } } },
        },
      });
      const about = (e: (typeof enrolments)[number]) => `${e.student.name}, ${sectionLabel(e.section.class.name, e.section.name)}`;
      if (to.includes("parents")) for (const e of enrolments) for (const g of e.student.guardians) add(g.userId, "parent", about(e), e.sectionId);
      if (to.includes("students")) {
        const logins = await tx.studentLogin.findMany({
          where: { schoolId, admissionNo: { in: enrolments.map((e) => e.student.admissionNo) } },
          select: { admissionNo: true, userId: true },
        });
        const userOf = new Map(logins.map((l) => [l.admissionNo, l.userId]));
        for (const e of enrolments) {
          const u = userOf.get(e.student.admissionNo);
          if (u) add(u, "student", about(e), e.sectionId);
        }
      }
    }
    if (to.includes("staff")) {
      const staff = await tx.membership.findMany({
        where: { schoolId, status: "active", role: { audience: "staff", ...(t.audience.roleIds.length ? { id: { in: t.audience.roleIds } } : {}) } },
        select: { userId: true },
      });
      for (const m of staff) add(m.userId, "staff", null, null);
    }
    if (!out.size) return [];
    const working = new Set(
      (
        await tx.membership.findMany({
          where: { schoolId, userId: { in: [...out.keys()] }, status: "active", user: { active: true } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    return [...out.values()].filter((r) => working.has(r.userId));
  }

  /** Who would get it, before sending. */
  preview(c: SchoolCtx, input: NoticeAudience): Promise<AudiencePreview> {
    return this.run(c, async (tx) => {
      const t = await this.target(tx, c.who.schoolId, await this.scope(tx, c), input);
      const people = await this.recipients(tx, c.who.schoolId, t);
      const withApp = await this.withApp(
        tx,
        c.who.schoolId,
        people.map((p) => p.userId),
      );
      return {
        label: t.label,
        total: people.length,
        parents: people.filter((p) => p.as === "parent").length,
        students: people.filter((p) => p.as === "student").length,
        staff: people.filter((p) => p.as === "staff").length,
        withoutApp: people.filter((p) => !withApp.has(p.userId)).length,
      };
    });
  }

  /** People among these with the app on at least one phone that hears from this school. */
  private async withApp(tx: Tx, schoolId: string, userIds: string[]) {
    if (!userIds.length) return new Set<string>();
    const rows = await tx.pushDevice.findMany({
      where: { userId: { in: userIds }, disabledAt: null, OR: [{ brandSchoolId: null }, { brandSchoolId: schoolId }] },
      select: { userId: true },
      distinct: ["userId"],
    });
    return new Set(rows.map((r) => r.userId));
  }

  // -------------------------------------------------------------------------
  // Writing and sending
  // -------------------------------------------------------------------------

  private async findNotice(tx: Tx, c: SchoolCtx, id: string, scope: Scope): Promise<NoticeRow> {
    if (!UUID.test(id)) throw Errors.notFound("Notice");
    const n = await tx.notice.findFirst({ where: { id, schoolId: c.who.schoolId, ...(scope.full ? {} : { createdBy: c.who.userId }) } });
    if (!n) throw Errors.notFound("Notice");
    return n;
  }

  /** Attachments as sent: { fileId } kept from the notice itself, or a new upload to confirm. */
  private async attachments(tx: Tx, c: SchoolCtx, noticeId: string | null, input: NoticeBody["attachments"]) {
    const schoolId = c.who.schoolId;
    const kept = noticeId ? await tx.noticeAttachment.findMany({ where: { schoolId, noticeId }, select: { fileId: true } }) : [];
    const ids: string[] = [];
    for (const a of input) {
      if ("fileId" in a) {
        if (!kept.some((k) => k.fileId === a.fileId)) throw Errors.notFound("File");
        ids.push(a.fileId);
      } else {
        const f = await this.files.confirmUpload(tx, schoolId, { purpose: "notice-attachment", ...a, uploadedBy: c.who.userId });
        ids.push(f.id);
      }
    }
    return [...new Set(ids)];
  }

  create(c: SchoolCtx, input: NoticeBody): Promise<NoticeDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const t = await this.target(tx, schoolId, await this.scope(tx, c), input.audience);
      const user = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const n = await tx.notice.create({
        data: {
          schoolId,
          title: input.title,
          body: input.body,
          tag: input.tag,
          urgent: input.urgent,
          needsAck: input.needsAck,
          audience: t.audience,
          audienceLabel: t.label,
          createdBy: c.who.userId,
          createdByName: user.name,
        },
      });
      const files = await this.attachments(tx, c, null, input.attachments);
      if (files.length) await tx.noticeAttachment.createMany({ data: files.map((fileId, position) => ({ schoolId, noticeId: n.id, fileId, position })) });
      await auditBy(tx, c, {
        action: "notice.create",
        entity: "notice",
        entityId: n.id,
        subject: n.title,
        after: { audience: t.label, urgent: n.urgent || undefined },
      });
      return this.detailIn(tx, c, n.id);
    });
  }

  update(c: SchoolCtx, id: string, input: NoticeBody): Promise<NoticeDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const scope = await this.scope(tx, c);
      const n = await this.findNotice(tx, c, id, scope);
      if (n.status !== "draft" && n.status !== "scheduled")
        throw Errors.conflict("NOTICE_SENT", "A sent notice can't be changed. Send a new one to correct it.");
      const t = await this.target(tx, schoolId, scope, input.audience);
      const files = await this.attachments(tx, c, id, input.attachments);
      await tx.noticeAttachment.deleteMany({ where: { schoolId, noticeId: id } });
      if (files.length) await tx.noticeAttachment.createMany({ data: files.map((fileId, position) => ({ schoolId, noticeId: id, fileId, position })) });
      const after = await tx.notice.update({
        where: { id },
        data: {
          title: input.title,
          body: input.body,
          tag: input.tag,
          urgent: input.urgent,
          needsAck: input.needsAck,
          audience: t.audience,
          audienceLabel: t.label,
        },
      });
      await auditBy(tx, c, {
        action: "notice.update",
        entity: "notice",
        entityId: id,
        subject: after.title,
        before: {
          title: n.title,
          audience: n.audienceLabel,
          urgent: n.urgent,
          needsAck: n.needsAck,
          body: n.body === after.body ? undefined : "(earlier text)",
        },
        after: {
          title: after.title,
          audience: after.audienceLabel,
          urgent: after.urgent,
          needsAck: after.needsAck,
          body: n.body === after.body ? undefined : "(new text)",
        },
      });
      return this.detailIn(tx, c, id);
    });
  }

  async send(c: SchoolCtx, id: string, input: SendNotice): Promise<NoticeDetail> {
    const when = input.sendAt ? new Date(input.sendAt) : null;
    const later = when && when.getTime() > Date.now() + 60_000 ? when : null;
    if (later && later.getTime() > Date.now() + 60 * DAY) throw Errors.validation("Schedule a notice within the next 60 days.");
    const queued = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const scope = await this.scope(tx, c);
      const n = await this.findNotice(tx, c, id, scope);
      if (n.status !== "draft" && n.status !== "scheduled") throw Errors.conflict("NOTICE_SENT", "This notice has already gone out.");
      const t = await this.target(tx, schoolId, scope, NoticeAudience.parse(n.audience));
      if (later) {
        await tx.notice.update({ where: { id }, data: { status: "scheduled", sendAt: later, audienceLabel: t.label } });
        await auditBy(tx, c, {
          action: "notice.schedule",
          entity: "notice",
          entityId: id,
          subject: n.title,
          after: { sendAt: later.toISOString(), audience: t.label },
        });
        return { later };
      }
      const ids = await this.deliverNow(tx, schoolId, n, t);
      await auditBy(tx, c, { action: "notice.send", entity: "notice", entityId: id, subject: n.title, after: { audience: t.label, recipients: ids.length } });
      return { ids };
    });
    if ("later" in queued && queued.later) {
      await this.jobs.add(
        "notify",
        SCHEDULED_NOTICE_JOB,
        { schoolId: c.who.schoolId, noticeId: id },
        { delay: queued.later.getTime() - Date.now(), jobId: `notice-${id}-${queued.later.getTime()}` },
      );
    } else if ("ids" in queued) {
      await this.queueDelivery(c.who.schoolId, id, queued.ids);
    }
    return this.detail(c, id);
  }

  /** Receipts and inbox rows for everyone in the audience; the notice becomes sent. Returns the inbox ids to deliver. */
  private async deliverNow(tx: Tx, schoolId: string, n: NoticeRow, t: Target): Promise<string[]> {
    const people = await this.recipients(tx, schoolId, t);
    if (!people.length) throw Errors.validation("Nobody would get this notice: no one in that audience can use the app yet.");
    for (let i = 0; i < people.length; i += 1000)
      await tx.noticeReceipt.createMany({
        data: people
          .slice(i, i + 1000)
          .map((p) => ({ schoolId, noticeId: n.id, userId: p.userId, as: p.as, about: p.about.join("; ") || null, sectionId: p.sectionId })),
      });
    const ids = await this.notify.inbox(
      tx,
      schoolId,
      people.map((p) => ({
        userId: p.userId,
        category: "notice",
        title: n.urgent ? `Urgent: ${n.title}` : n.title,
        body: excerpt(n.body, 180),
        urgent: n.urgent,
        data: { noticeId: n.id },
      })),
    );
    await tx.notice.update({ where: { id: n.id }, data: { status: "sent", sentAt: new Date(), recipients: people.length, audienceLabel: t.label } });
    return ids;
  }

  private async queueDelivery(schoolId: string, noticeId: string, ids: string[]) {
    const n = await this.db.school(schoolId, (tx) =>
      tx.notice.findFirstOrThrow({ where: { id: noticeId, schoolId }, select: { title: true, urgent: true, school: { select: { name: true } } } }),
    );
    const school = n.school.name.slice(0, 30);
    const title = n.title.length > 30 ? `${n.title.slice(0, 29)}…` : n.title;
    await this.notify.queue({
      schoolId,
      notificationIds: ids,
      kind: n.urgent ? "urgent" : "notice",
      sms: { text: `Notice from ${school}: ${title}. Open the school app to read it.`, dltTemplateId: env().SMS_DLT_NOTICE_TEMPLATE_ID },
      whatsapp: { template: env().WHATSAPP_NOTICE_TEMPLATE, params: [n.school.name, n.title] },
    });
  }

  /** The worker, at the scheduled time. A notice changed or cancelled since is left alone. */
  async sendScheduled(schoolId: string, noticeId: string) {
    const ids = await this.db.school(schoolId, async (tx) => {
      // the notice's own job and the sweep below may both arrive: the second waits here, then finds it sent
      await tx.$queryRaw`select id from notices where id = ${noticeId}::uuid and school_id = ${schoolId}::uuid for update`;
      const n = await tx.notice.findFirst({ where: { id: noticeId, schoolId } });
      if (!n || n.status !== "scheduled" || !n.sendAt || n.sendAt.getTime() > Date.now() + 60_000) return null;
      try {
        const t = await this.target(tx, schoolId, { full: true, sections: null }, NoticeAudience.parse(n.audience));
        const sent = await this.deliverNow(tx, schoolId, n, t);
        await audit(tx, schoolId, {
          action: "notice.send",
          entity: "notice",
          entityId: n.id,
          subject: n.title,
          actorType: "system",
          after: { audience: t.label, recipients: sent.length, scheduled: true },
        });
        return sent;
      } catch (e) {
        // a class removed since, or nobody left in the audience: back to a draft for the sender to look at
        await tx.notice.update({ where: { id: n.id }, data: { status: "draft", sendAt: null } });
        await audit(tx, schoolId, {
          action: "notice.cancel",
          entity: "notice",
          entityId: n.id,
          subject: n.title,
          actorType: "system",
          after: { reason: (e as Error).message },
        });
        this.log.warn(`school ${schoolId}: scheduled notice ${n.id} not sent: ${(e as Error).message}`);
        return null;
      }
    });
    if (ids) await this.queueDelivery(schoolId, noticeId, ids);
    return { sent: ids?.length ?? 0 };
  }

  /**
   * The safety net for scheduled notices, across schools: any still waiting a
   * minute after their time (their delayed job was lost with Redis, or the
   * worker was down) are sent now, one school transaction each.
   */
  async sendDue() {
    const due = await this.report.query<{ school_id: string; id: string }>(
      "select school_id, id from notices where status = 'scheduled' and send_at < now() - interval '1 minute' order by send_at limit 200",
    );
    let sent = 0;
    for (const row of due) {
      try {
        sent += (await this.sendScheduled(row.school_id, row.id)).sent;
      } catch (e) {
        this.log.error(`school ${row.school_id}: due notice ${row.id} not sent: ${(e as Error).message}`);
      }
    }
    return { due: due.length, sent };
  }

  cancel(c: SchoolCtx, id: string): Promise<NoticeDetail> {
    return this.run(c, async (tx) => {
      const n = await this.findNotice(tx, c, id, await this.scope(tx, c));
      if (n.status !== "scheduled") throw Errors.conflict("NOT_SCHEDULED", "Only a scheduled notice can be cancelled.");
      await tx.notice.update({ where: { id }, data: { status: "cancelled", cancelledAt: new Date() } });
      await auditBy(tx, c, { action: "notice.cancel", entity: "notice", entityId: id, subject: n.title, before: { sendAt: n.sendAt?.toISOString() } });
      return this.detailIn(tx, c, id);
    });
  }

  /** A new draft with the same words, audience and files: to send again or to another class. */
  duplicate(c: SchoolCtx, id: string): Promise<NoticeDetail> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const n = await this.findNotice(tx, c, id, await this.scope(tx, c));
      const user = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
      const copy = await tx.notice.create({
        data: {
          schoolId,
          title: n.title,
          body: n.body,
          tag: n.tag,
          urgent: n.urgent,
          needsAck: n.needsAck,
          audience: n.audience ?? {},
          audienceLabel: n.audienceLabel,
          createdBy: c.who.userId,
          createdByName: user.name,
        },
      });
      const files = await tx.noticeAttachment.findMany({ where: { schoolId, noticeId: id }, orderBy: { position: "asc" } });
      if (files.length)
        await tx.noticeAttachment.createMany({ data: files.map((f) => ({ schoolId, noticeId: copy.id, fileId: f.fileId, position: f.position })) });
      await auditBy(tx, c, {
        action: "notice.create",
        entity: "notice",
        entityId: copy.id,
        subject: copy.title,
        after: { audience: copy.audienceLabel, copiedFrom: n.title },
      });
      return this.detailIn(tx, c, copy.id);
    });
  }

  remove(c: SchoolCtx, id: string): Promise<void> {
    return this.run(c, async (tx) => {
      const n = await this.findNotice(tx, c, id, await this.scope(tx, c));
      if (n.status === "sent" || n.status === "scheduled")
        throw Errors.conflict("NOTICE_IN_USE", n.status === "sent" ? "A sent notice stays on record." : "Cancel the scheduled notice first.");
      await tx.notice.delete({ where: { id } });
      await auditBy(tx, c, { action: "notice.delete", entity: "notice", entityId: id, subject: n.title });
    });
  }

  // -------------------------------------------------------------------------
  // Reading: the office's lists and the receipts
  // -------------------------------------------------------------------------

  list(c: SchoolCtx, q: { status: "all" | NoticeStatus; q?: string; cursor?: string; limit: number }): Promise<NoticePage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const scope = await this.scope(tx, c);
      const base = { schoolId, ...(scope.full ? {} : { createdBy: c.who.userId }) };
      const where = {
        ...base,
        ...(q.status !== "all" ? { status: q.status } : {}),
        ...(q.q
          ? { OR: [{ title: { contains: q.q, mode: "insensitive" as const } }, { audienceLabel: { contains: q.q, mode: "insensitive" as const } }] }
          : {}),
        ...(q.cursor && UUID.test(q.cursor) ? { id: { lt: q.cursor } } : {}),
      };
      const [rows, groups] = await Promise.all([
        tx.notice.findMany({ where, orderBy: { id: "desc" }, take: q.limit + 1, include: { _count: { select: { attachments: true } } } }),
        tx.notice.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
      ]);
      const page = rows.slice(0, q.limit);
      const counts = await this.counts(
        tx,
        schoolId,
        page.map((r) => r.id),
      );
      const statusCounts = { draft: 0, scheduled: 0, sent: 0, cancelled: 0 } as Record<NoticeStatus, number>;
      for (const g of groups) statusCounts[g.status] = g._count._all;
      return {
        items: page.map((r) => this.item(r, counts.get(r.id), r._count.attachments)),
        nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
        statusCounts,
      };
    });
  }

  /** Notices as Excel: the list's filters, every page (up to 5,000), with how many read and acknowledged each. */
  async export(c: SchoolCtx, q: { status: "all" | NoticeStatus; q?: string }) {
    const list = await this.list(c, { ...q, limit: 5000 });
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    const pct = (part: number, of: number) => (of ? Math.round((part / of) * 100) : null);
    const n = list.items.length;
    const data = await listWorkbook({
      sheet: "Notices",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "Title", width: 36 },
        { header: "Kind", width: 10 },
        { header: "Status", width: 11 },
        { header: "Sent to", width: 28 },
        { header: "Sent or due", width: 18, type: "datetime" },
        { header: "Urgent", width: 8 },
        { header: "Asks to acknowledge", width: 12 },
        { header: "People", width: 9, type: "number" },
        { header: "Read", width: 9, type: "number" },
        { header: "Read %", width: 8, type: "number" },
        { header: "Acknowledged", width: 13, type: "number" },
        { header: "Acknowledged %", width: 14, type: "number" },
        { header: "Attachments", width: 11, type: "number" },
        { header: "Written by", width: 20 },
      ],
      rows: list.items.map((r) => {
        const sent = r.status === "sent";
        const k = r.counts;
        return [
          r.title,
          NOTICE_TAGS[r.tag],
          NOTICE_STATUS_LABEL[r.status],
          r.audienceLabel,
          r.sentAt ?? r.sendAt,
          r.urgent ? "Yes" : null,
          r.needsAck ? "Yes" : null,
          sent ? k.total : null,
          sent ? k.read : null,
          sent ? pct(k.read, k.total) : null,
          sent && r.needsAck ? k.acknowledged : null,
          sent && r.needsAck ? pct(k.acknowledged, k.total) : null,
          r.attachments || null,
          r.createdByName,
        ];
      }),
      note: `${n} ${n === 1 ? "notice" : "notices"}${q.status !== "all" ? `, ${NOTICE_STATUS_LABEL[q.status].toLowerCase()}` : ""}${q.q ? `, matching "${q.q}"` : ""}. People: everyone it was sent to; Read and Acknowledged count them in the app.`,
    });
    return { data, fileName: "Notices.xlsx" };
  }

  private async counts(tx: Tx, schoolId: string, noticeIds: string[]) {
    if (!noticeIds.length) return new Map<string, { total: number; read: number; acknowledged: number }>();
    const g = await tx.noticeReceipt.groupBy({
      by: ["noticeId"],
      where: { schoolId, noticeId: { in: noticeIds } },
      _count: { _all: true, readAt: true, acknowledgedAt: true },
    });
    return new Map(g.map((r) => [r.noticeId, { total: r._count._all, read: r._count.readAt, acknowledged: r._count.acknowledgedAt }]));
  }

  private item(r: NoticeRow, counts: { total: number; read: number; acknowledged: number } | undefined, attachments: number): NoticeListItem {
    return {
      id: r.id,
      title: r.title,
      excerpt: excerpt(r.body),
      tag: r.tag as NoticeTag,
      urgent: r.urgent,
      needsAck: r.needsAck,
      status: r.status,
      audienceLabel: r.audienceLabel,
      sendAt: r.sendAt?.toISOString() ?? null,
      sentAt: r.sentAt?.toISOString() ?? null,
      counts: counts ?? { total: r.recipients, read: 0, acknowledged: 0 },
      attachments,
      createdByName: r.createdByName,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  detail(c: SchoolCtx, id: string): Promise<NoticeDetail> {
    return this.run(c, (tx) => this.detailIn(tx, c, id));
  }

  private async fileRefs(tx: Tx, schoolId: string, noticeId: string): Promise<FileRef[]> {
    const rows = await tx.noticeAttachment.findMany({ where: { schoolId, noticeId }, orderBy: { position: "asc" }, include: { file: true } });
    return Promise.all(
      rows.map(async (a) => ({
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

  /** The chosen students of a notice, with their class this year (a leaver's last class), in the order the picker lists them. */
  private async pickedStudents(tx: Tx, schoolId: string, ids: string[]): Promise<NoticeDetail["students"]> {
    if (!ids.length) return [];
    const rows = await tx.student.findMany({
      where: { schoolId, id: { in: ids } },
      select: {
        id: true,
        name: true,
        enrolments: { orderBy: { session: { startsOn: "desc" } }, take: 1, select: { section: { select: { name: true, class: { select: { name: true } } } } } },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => {
      const r = byId.get(id);
      if (!r) return [];
      const e = r.enrolments[0];
      return [{ id: r.id, name: r.name, classLabel: e ? sectionLabel(e.section.class.name, e.section.name) : null }];
    });
  }

  private async detailIn(tx: Tx, c: SchoolCtx, id: string): Promise<NoticeDetail> {
    const schoolId = c.who.schoolId;
    const scope = await this.scope(tx, c);
    const n = await this.findNotice(tx, c, id, scope);
    const [counts, files, byAs, bySec, deliveries] = await Promise.all([
      this.counts(tx, schoolId, [id]),
      this.fileRefs(tx, schoolId, id),
      tx.noticeReceipt.groupBy({ by: ["as"], where: { schoolId, noticeId: id }, _count: { _all: true, readAt: true, acknowledgedAt: true } }),
      tx.noticeReceipt.groupBy({
        by: ["sectionId"],
        where: { schoolId, noticeId: id, sectionId: { not: null } },
        _count: { _all: true, readAt: true, acknowledgedAt: true },
      }),
      n.status === "sent"
        ? tx.notificationDelivery.groupBy({
            by: ["channel", "status", "error"],
            where: { schoolId, notification: { category: "notice", data: { path: ["noticeId"], equals: id } } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);
    const sections = bySec.length
      ? await tx.section.findMany({
          where: { schoolId, id: { in: bySec.map((s) => s.sectionId!) } },
          include: { class: { select: { name: true, position: true } } },
        })
      : [];
    const order = (x: { class: { position: number }; name: string }) => x.class.position * 1000 + x.name.charCodeAt(0);
    const GROUP: Record<As, string> = { parent: NOTICE_TO_LABEL.parents, student: NOTICE_TO_LABEL.students, staff: NOTICE_TO_LABEL.staff };
    const stats = (g: { _count: { _all: number; readAt: number; acknowledgedAt: number } }) => ({
      total: g._count._all,
      read: g._count.readAt,
      acknowledged: g._count.acknowledgedAt,
    });
    const byGroup: NoticeGroupStats[] = (["parent", "student", "staff"] as As[]).flatMap((k) => {
      const g = byAs.find((x) => x.as === k);
      return g ? [{ key: k, label: GROUP[k], ...stats(g) }] : [];
    });
    const bySection: NoticeGroupStats[] = sections
      .sort((a, b) => order(a) - order(b))
      .map((s) => ({ key: s.id, label: sectionLabel(s.class.name, s.name), ...stats(bySec.find((x) => x.sectionId === s.id)!) }));
    const d = { push: 0, sms: 0, whatsapp: 0, failed: 0, noApp: 0 };
    for (const g of deliveries) {
      if (g.status === "failed") d.failed += g._count._all;
      else if (g.status === "skipped" && g.channel === "push" && g.error === NO_APP) d.noApp += g._count._all;
      else if (g.status === "sent" && (g.channel === "push" || g.channel === "sms" || g.channel === "whatsapp")) d[g.channel] += g._count._all;
    }
    const audience = NoticeAudience.parse(n.audience);
    return {
      ...this.item(n, counts.get(id), files.length),
      body: n.body,
      audience,
      files,
      byGroup,
      bySection,
      deliveries: d,
      canEdit: n.status === "draft" || n.status === "scheduled",
      students: await this.pickedStudents(tx, schoolId, audience.studentIds),
    };
  }

  receipts(c: SchoolCtx, id: string, q: ReceiptQuery): Promise<ReceiptPage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      await this.findNotice(tx, c, id, await this.scope(tx, c));
      const rows = await tx.noticeReceipt.findMany({
        where: {
          schoolId,
          noticeId: id,
          ...(q.group ? { as: q.group } : {}),
          ...(q.sectionId && UUID.test(q.sectionId) ? { sectionId: q.sectionId } : {}),
          ...(q.filter === "unread" ? { readAt: null } : q.filter === "read" ? { readAt: { not: null } } : {}),
          ...(q.filter === "unacknowledged" ? { acknowledgedAt: null } : q.filter === "acknowledged" ? { acknowledgedAt: { not: null } } : {}),
          ...(q.q
            ? { OR: [{ user: { name: { contains: q.q, mode: "insensitive" as const } } }, { about: { contains: q.q, mode: "insensitive" as const } }] }
            : {}),
          ...(q.cursor && UUID.test(q.cursor) ? { id: { gt: q.cursor } } : {}),
        },
        orderBy: { id: "asc" },
        take: q.limit + 1,
        include: { user: { select: { name: true, phone: true } } },
      });
      const page = rows.slice(0, q.limit);
      const withApp = await this.withApp(
        tx,
        schoolId,
        page.map((r) => r.userId),
      );
      const phones = can(c.who, "guardians.view");
      return {
        items: page.map((r) => ({
          id: r.id,
          name: r.user.name,
          as: r.as as As,
          about: r.about,
          phone: r.user.phone ? (phones || r.as === "staff" ? r.user.phone : maskPhone(r.user.phone)) : null,
          hasApp: withApp.has(r.userId),
          readAt: r.readAt?.toISOString() ?? null,
          acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
        })),
        nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
      };
    });
  }

  // -------------------------------------------------------------------------
  // The school's channel rules
  // -------------------------------------------------------------------------

  settings(c: SchoolCtx): Promise<NotifySettingsView> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { notify: true, plan: { select: { limits: true } } } });
      const members = await tx.membership.findMany({
        where: { schoolId, status: "active", user: { active: true } },
        select: { userId: true },
        distinct: ["userId"],
      });
      const [smsThisMonth, withApp] = await Promise.all([
        tx.notificationDelivery.count({ where: { schoolId, channel: "sms", status: "sent", createdAt: { gte: monthStart() } } }),
        this.withApp(
          tx,
          schoolId,
          members.map((m) => m.userId),
        ),
      ]);
      return {
        settings: notifySettings(school.notify),
        available: this.notify.available(),
        smsThisMonth,
        smsLimit: (school.plan?.limits as { smsPerMonth?: number } | null)?.smsPerMonth ?? null,
        withApp: withApp.size,
        people: members.length,
      };
    });
  }

  async saveSettings(c: SchoolCtx, input: NotifySettings): Promise<NotifySettingsView> {
    const available = this.notify.available();
    if (!available.whatsapp && Object.values(input).some((k) => k.whatsapp !== "never"))
      throw Errors.validation("WhatsApp isn't set up on the platform yet, so it can't be turned on.");
    await this.run(c, async (tx) => {
      const before = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { notify: true } });
      await tx.school.update({ where: { id: c.who.schoolId }, data: { notify: input } });
      const was = notifySettings(before.notify);
      const flat = (s: NotifySettings) => ({
        noticeSms: s.notice.sms,
        noticeWhatsapp: s.notice.whatsapp,
        urgentSms: s.urgent.sms,
        urgentWhatsapp: s.urgent.whatsapp,
        attendanceSms: s.attendance.sms,
        attendanceWhatsapp: s.attendance.whatsapp,
        feesSms: s.fees.sms,
        feesWhatsapp: s.fees.whatsapp,
        receiptSms: s.receipt.sms,
        receiptWhatsapp: s.receipt.whatsapp,
      });
      await auditBy(tx, c, { action: "school.notify", entity: "school", entityId: c.who.schoolId, before: flat(was), after: flat(input) });
    });
    return this.settings(c);
  }

  // -------------------------------------------------------------------------
  // The app's side: my notices, my inbox, my phones and what I mute
  // -------------------------------------------------------------------------

  myNotices(c: SchoolCtx, q: { cursor?: string; limit: number; unread?: boolean }): Promise<MyNoticePage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const me = { schoolId, userId: c.who.userId, notice: { status: "sent" as const } };
      const [rows, unread] = await Promise.all([
        tx.noticeReceipt.findMany({
          where: { ...me, ...(q.unread ? { readAt: null } : {}), ...(q.cursor && UUID.test(q.cursor) ? { id: { lt: q.cursor } } : {}) },
          orderBy: { id: "desc" },
          take: q.limit + 1,
          include: { notice: { include: { _count: { select: { attachments: true } } } } },
        }),
        tx.noticeReceipt.count({ where: { ...me, readAt: null } }),
      ]);
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((r) => this.mine(r, r.notice, r.notice._count.attachments)),
        nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
        unread,
      };
    });
  }

  private mine(
    r: { about: string | null; readAt: Date | null; acknowledgedAt: Date | null; createdAt: Date },
    n: NoticeRow,
    attachments: number,
  ): MyNoticeItem {
    return {
      id: n.id,
      title: n.title,
      excerpt: excerpt(n.body),
      tag: n.tag as NoticeTag,
      urgent: n.urgent,
      needsAck: n.needsAck,
      about: r.about,
      from: n.createdByName,
      sentAt: (n.sentAt ?? r.createdAt).toISOString(),
      readAt: r.readAt?.toISOString() ?? null,
      acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
      attachments,
    };
  }

  /** Opening a notice marks it read (and its inbox message). */
  myNotice(c: SchoolCtx, id: string): Promise<MyNoticeDetail> {
    return this.run(c, async (tx) => {
      const r = await this.myReceipt(tx, c, id);
      const now = new Date();
      if (!r.readAt) {
        await tx.noticeReceipt.update({ where: { id: r.id }, data: { readAt: now } });
        await this.readInbox(tx, c, id, now);
      }
      const files = await this.fileRefs(tx, c.who.schoolId, id);
      return { ...this.mine({ ...r, readAt: r.readAt ?? now }, r.notice, files.length), body: r.notice.body, files };
    });
  }

  acknowledge(c: SchoolCtx, id: string): Promise<MyNoticeDetail> {
    return this.run(c, async (tx) => {
      const r = await this.myReceipt(tx, c, id);
      if (!r.notice.needsAck) throw Errors.validation("This notice doesn't ask for an acknowledgement.");
      const now = new Date();
      const updated = await tx.noticeReceipt.update({ where: { id: r.id }, data: { acknowledgedAt: r.acknowledgedAt ?? now, readAt: r.readAt ?? now } });
      if (!r.readAt) await this.readInbox(tx, c, id, now);
      const files = await this.fileRefs(tx, c.who.schoolId, id);
      return { ...this.mine(updated, r.notice, files.length), body: r.notice.body, files };
    });
  }

  private async myReceipt(tx: Tx, c: SchoolCtx, noticeId: string) {
    if (!UUID.test(noticeId)) throw Errors.notFound("Notice");
    const r = await tx.noticeReceipt.findFirst({
      where: { schoolId: c.who.schoolId, noticeId, userId: c.who.userId, notice: { status: "sent" } },
      include: { notice: true },
    });
    if (!r) throw Errors.notFound("Notice");
    return r;
  }

  private readInbox(tx: Tx, c: SchoolCtx, noticeId: string, at: Date) {
    return tx.notification.updateMany({
      where: { schoolId: c.who.schoolId, userId: c.who.userId, readAt: null, category: "notice", data: { path: ["noticeId"], equals: noticeId } },
      data: { readAt: at },
    });
  }

  inbox(c: SchoolCtx, q: { cursor?: string; limit: number; unread?: boolean }) {
    return this.run(c, async (tx) => {
      const me = { schoolId: c.who.schoolId, userId: c.who.userId };
      const [rows, unread] = await Promise.all([
        tx.notification.findMany({
          where: { ...me, ...(q.unread ? { readAt: null } : {}), ...(q.cursor && UUID.test(q.cursor) ? { id: { lt: q.cursor } } : {}) },
          orderBy: { id: "desc" },
          take: q.limit + 1,
        }),
        tx.notification.count({ where: { ...me, readAt: null } }),
      ]);
      const page = rows.slice(0, q.limit);
      return {
        items: page.map((n) => ({
          id: n.id,
          category: n.category,
          title: n.title,
          body: n.body,
          urgent: n.urgent,
          data: n.data as Record<string, string>,
          readAt: n.readAt?.toISOString() ?? null,
          createdAt: n.createdAt.toISOString(),
        })),
        nextCursor: rows.length > q.limit ? page[page.length - 1]!.id : null,
        unread,
      };
    });
  }

  read(c: SchoolCtx, id: string | "all") {
    return this.run(c, async (tx) => {
      const me = { schoolId: c.who.schoolId, userId: c.who.userId };
      if (id !== "all") {
        if (!UUID.test(id)) throw Errors.notFound("Message");
        const n = await tx.notification.findFirst({ where: { ...me, id } });
        if (!n) throw Errors.notFound("Message");
        if (!n.readAt) await tx.notification.update({ where: { id }, data: { readAt: new Date() } });
      } else {
        await tx.notification.updateMany({ where: { ...me, readAt: null }, data: { readAt: new Date() } });
      }
      return { unread: await tx.notification.count({ where: { ...me, readAt: null } }) };
    });
  }

  /** The app's push token: the same phone signed in again simply moves to this person. */
  async registerDevice(c: SchoolCtx, input: z.output<typeof RegisterDevice>) {
    // the school a school's own app reaches, from its registration (read before the school's transaction)
    const reach = c.who.appBrand ? await this.apps.reach(c.who.appBrand) : null;
    return this.run(c, async (tx) => {
      let brandSchoolId: string | null = null;
      if (reach) {
        brandSchoolId = reach.kind === "school" ? reach.school.id : reach.kind === "none" ? c.who.schoolId : null;
      } else if (input.brand) {
        // builds from before the app named itself send their school's code
        const s = await tx.school.findFirst({ where: { code: input.brand.toUpperCase() }, select: { id: true } });
        brandSchoolId = s?.id ?? null;
      }
      await tx.pushDevice.upsert({
        where: { token: input.token },
        create: { token: input.token, userId: c.who.userId, platform: input.platform, locale: input.locale, brandSchoolId },
        update: { userId: c.who.userId, platform: input.platform, locale: input.locale, brandSchoolId, lastSeenAt: new Date(), disabledAt: null },
      });
      return { devices: await tx.pushDevice.count({ where: { userId: c.who.userId, disabledAt: null } }) };
    });
  }

  /** Signing out of a phone: it stops getting this person's pushes. Only their own token can be removed. */
  forgetDevice(c: SchoolCtx, token: string) {
    return this.run(c, async (tx) => {
      await tx.pushDevice.deleteMany({ where: { token, userId: c.who.userId } });
    });
  }

  /**
   * The categories this person can get: staff don't get attendance or fees
   * about their own children unless they are parents too; they do get parents'
   * requests to answer.
   */
  private categoriesFor(c: SchoolCtx): NotifyCategory[] {
    if (c.who.audience === "staff") return ["notice", "homework", "exams", "requests"];
    return Object.keys(NOTIFY_CATEGORIES) as NotifyCategory[];
  }

  prefs(c: SchoolCtx): Promise<NotifyPrefsView> {
    return this.run(c, async (tx) => {
      const p = await tx.notificationPref.findFirst({ where: { schoolId: c.who.schoolId, userId: c.who.userId } });
      const devices = await tx.pushDevice.count({ where: { userId: c.who.userId, disabledAt: null } });
      const keys = this.categoriesFor(c);
      return {
        muted: ((p?.muted ?? []) as NotifyCategory[]).filter((m) => keys.includes(m)),
        categories: keys.map((key) => ({ key, label: NOTIFY_CATEGORIES[key].label, hint: NOTIFY_CATEGORIES[key].hint })),
        devices,
      };
    });
  }

  async savePrefs(c: SchoolCtx, input: NotifyPrefs): Promise<NotifyPrefsView> {
    await this.run(c, (tx) =>
      tx.notificationPref.upsert({
        where: { schoolId_userId: { schoolId: c.who.schoolId, userId: c.who.userId } },
        create: { schoolId: c.who.schoolId, userId: c.who.userId, muted: [...new Set(input.muted)] },
        update: { muted: [...new Set(input.muted)] },
      }),
    );
    return this.prefs(c);
  }
}
