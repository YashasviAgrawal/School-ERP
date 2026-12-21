import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  DATA_COPY_KEEP_DAYS,
  DATA_REQUEST_KINDS,
  type DataRequestKind,
  type DataRequestQuery,
  type DataRequestStatus,
  type DataRequestView,
  type ErasePreview,
  type FileLink,
  type NewDataRequest,
  PRIVACY_VERSION,
  PrivacyContact,
  type PrivacySummary,
  type PrivacyView,
} from "@erp/contracts";
import { Prisma } from "@erp/db";
import { Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy } from "../common/school-ctx";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { firstName } from "../fees/common";
import { newKey } from "../files/keys";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { NotifyService } from "../notify/notify.service";
import { syncParentAccess } from "../people/guardians";
import { gatherCopy, writeCopyZip } from "./data-copy";

export const DATA_COPY_JOB = "data-copy";
export const EXPIRE_DATA_COPIES_JOB = "expire-data-copies";

type CopyJob = { schoolId: string; requestId: string };
type Query = { status: NonNullable<DataRequestQuery["status"]> };

/** What a deletion takes away, and what the law has the school keep. */
const ERASE_REMOVES = [
  'The child\'s name (shown as "Removed student" with the admission number), date of birth, gender, blood group, category, religion, mother tongue, address and previous school',
  "The photo, the documents given at admission and the report card PDFs",
  "Parents' links to the child, and their app access where they have no other child here",
  "Call notes and fee reminders about the family",
];
const ERASE_KEEPS = [
  "Fee receipts and payments, for the accounts the law requires",
  "The admission number and the certificate register, including transfer certificates",
  "Attendance and marks, without the name, in the class's records",
  "The audit log and the log of who opened the record",
];

/**
 * Privacy under India's DPDP Act 2023: the notice parents accept, families'
 * requests (a copy, a correction, deletion) and the school's answers.
 */
@Injectable()
export class PrivacyService implements OnModuleInit {
  private readonly log = new Logger("Privacy");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    processor("bulk", DATA_COPY_JOB, (job) => {
      const d = job.data as CopyJob;
      return this.runCopy(d.schoolId, d.requestId);
    });
    processor("platform", EXPIRE_DATA_COPIES_JOB, () => this.expireCopies());
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  /* ------------------------------------------------------------ the notice */

  view(c: SchoolCtx): Promise<PrivacyView> {
    return this.run(c, async (tx) => {
      const school = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, privacyContact: true } });
      const consent = await tx.privacyConsent.findFirst({
        where: { schoolId: c.who.schoolId, userId: c.who.userId, version: PRIVACY_VERSION },
        select: { acceptedAt: true },
      });
      return {
        version: PRIVACY_VERSION,
        schoolName: school.name,
        contact: readContact(school.privacyContact),
        acceptedAt: consent?.acceptedAt.toISOString() ?? null,
        needed: c.who.audience === "parent" && !consent,
      };
    });
  }

  /** A parent accepts the notice they were shown. An older version can't be accepted: the app shows the new one. */
  async accept(c: SchoolCtx, version: string, device: string | null): Promise<PrivacyView> {
    if (version !== PRIVACY_VERSION) throw Errors.conflict("NOTICE_CHANGED", "The privacy notice has changed. Please read the new one.");
    await this.run(c, (tx) =>
      tx.privacyConsent.upsert({
        where: { schoolId_userId_version: { schoolId: c.who.schoolId, userId: c.who.userId, version } },
        create: { schoolId: c.who.schoolId, userId: c.who.userId, version, ip: c.ip, device: device?.slice(0, 200) ?? null },
        update: {},
      }),
    );
    return this.view(c);
  }

  /** The notice's version, its contact, how many parents have accepted it, and requests waiting. */
  summary(c: SchoolCtx): Promise<PrivacySummary> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { privacyContact: true } });
      const parentRole = { schoolId, status: "active" as const, role: { key: "parent" } };
      const [parents, accepted, open] = await Promise.all([
        tx.membership.count({ where: parentRole }),
        tx.privacyConsent.count({ where: { schoolId, version: PRIVACY_VERSION, user: { memberships: { some: parentRole } } } }),
        tx.dataRequest.count({ where: { schoolId, status: { in: ["open", "working"] } } }),
      ]);
      return { version: PRIVACY_VERSION, contact: readContact(school.privacyContact), parents, accepted, open };
    });
  }

  /** Who families contact about their data; named in the notice. Null: the school office. */
  setContact(c: SchoolCtx, contact: PrivacyContact | null): Promise<PrivacySummary> {
    return this.run(c, async (tx) => {
      const before = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { privacyContact: true } });
      await tx.school.update({ where: { id: c.who.schoolId }, data: { privacyContact: contact ? (contact as Prisma.InputJsonValue) : Prisma.DbNull } });
      await auditBy(tx, c, {
        action: "privacy.contact",
        entity: "school",
        entityId: c.who.schoolId,
        subject: "Privacy contact",
        before: readContact(before.privacyContact),
        after: contact,
      });
    }).then(() => this.summary(c));
  }

  /* ------------------------------------------------------- families' requests */

  /** A parent asks about one of their children. */
  async ask(c: SchoolCtx, input: NewDataRequest & { kind: DataRequestKind }): Promise<DataRequestView> {
    if (c.who.audience === "student") throw Errors.forbidden("ask this; your parent can ask from their own app");
    if (c.who.audience !== "parent") throw Errors.notFound("Student");
    const id = await this.run(c, async (tx) => {
      const link = await tx.studentGuardian.findFirst({
        where: { schoolId: c.who.schoolId, userId: c.who.userId, studentId: input.studentId },
        include: { student: { select: { name: true } } },
      });
      if (!link) throw Errors.notFound("Student");
      return this.create(tx, c, link.studentId, link.student.name, c.who.userId, input.kind, input.details ?? null);
    });
    return this.one(c, id);
  }

  /** The school records a request a family made at the office or in writing. */
  async record(c: SchoolCtx, input: NewDataRequest & { kind: DataRequestKind; guardianUserId: string }): Promise<DataRequestView> {
    const id = await this.run(c, async (tx) => {
      if (!UUID.test(input.studentId)) throw Errors.notFound("Student");
      const student = await tx.student.findFirst({ where: { schoolId: c.who.schoolId, id: input.studentId }, select: { id: true } });
      if (!student) throw Errors.notFound("Student");
      const link = await tx.studentGuardian.findFirst({
        where: { schoolId: c.who.schoolId, userId: input.guardianUserId, studentId: input.studentId },
        include: { student: { select: { name: true } } },
      });
      if (!link) throw Errors.validation("Pick one of this student's parents or guardians.");
      return this.create(tx, c, link.studentId, link.student.name, input.guardianUserId, input.kind, input.details ?? null);
    });
    return this.one(c, id);
  }

  private async create(tx: Tx, c: SchoolCtx, studentId: string, studentName: string, userId: string, kind: DataRequestKind, details: string | null) {
    const schoolId = c.who.schoolId;
    const open = await tx.dataRequest.findFirst({ where: { schoolId, studentId, kind, status: { in: ["open", "working"] } } });
    if (open) throw Errors.conflict("ALREADY_ASKED", "This has already been asked for. The school will answer in the app.");
    const erased = await tx.student.findFirst({ where: { schoolId, id: studentId, erasedAt: { not: null } }, select: { id: true } });
    if (erased) throw Errors.conflict("ALREADY_ERASED", "This child's details have already been deleted.");
    const r = await tx.dataRequest.create({ data: { schoolId, studentId, kind, requestedById: userId, details } });
    await auditBy(tx, c, {
      action: "privacy.request",
      entity: "data_request",
      entityId: r.id,
      subject: studentName,
      // byFamily: asked in the app rather than recorded by the office
      after: { kind: DATA_REQUEST_KINDS[kind].label, details, byFamily: userId === c.who.userId },
    });
    return r.id;
  }

  /** A parent's own requests, about any of their children. */
  mine(c: SchoolCtx): Promise<DataRequestView[]> {
    if (c.who.audience !== "parent") return Promise.resolve([]);
    return this.run(c, async (tx) => {
      const rows = await tx.dataRequest.findMany({
        where: { schoolId: c.who.schoolId, requestedById: c.who.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: INCLUDE,
      });
      return rows.map(view);
    });
  }

  /** A five-minute link to a family's copy, for the parent who asked. */
  async myCopyLink(c: SchoolCtx, id: string): Promise<FileLink> {
    if (!UUID.test(id) || c.who.audience !== "parent") throw Errors.notFound("Request");
    const r = await this.run(c, (tx) =>
      tx.dataRequest.findFirst({
        where: { id, schoolId: c.who.schoolId, requestedById: c.who.userId },
        include: { file: true, student: { select: { name: true } } },
      }),
    );
    if (!r) throw Errors.notFound("Request");
    return this.copyLink(r);
  }

  /** The same link for the school (to hand over at the office). */
  async copyLinkForSchool(c: SchoolCtx, id: string): Promise<FileLink> {
    if (!UUID.test(id)) throw Errors.notFound("Request");
    const r = await this.run(c, (tx) =>
      tx.dataRequest.findFirst({ where: { id, schoolId: c.who.schoolId }, include: { file: true, student: { select: { name: true } } } }),
    );
    if (!r) throw Errors.notFound("Request");
    return this.copyLink(r);
  }

  private async copyLink(r: {
    kind: string;
    status: string;
    expiresAt: Date | null;
    file: { key: string; name: string | null; deletedAt: Date | null } | null;
  }) {
    if (r.kind !== "copy" || r.status !== "done" || !r.file || r.file.deletedAt) throw Errors.conflict("COPY_NOT_READY", "This copy isn't ready to download.");
    if (r.expiresAt && r.expiresAt < new Date()) throw Errors.conflict("COPY_EXPIRED", "This copy has expired. Ask for a new one.");
    const seconds = 5 * 60;
    const url = await this.store.signDownload(r.file.key, { fileName: r.file.name ?? "data.zip", expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  /* ------------------------------------------------------- the school's side */

  list(c: SchoolCtx, q: Query): Promise<DataRequestView[]> {
    return this.run(c, async (tx) => {
      const status: DataRequestStatus[] =
        q.status === "open" ? ["open", "working"] : q.status === "closed" ? ["done", "declined"] : ["open", "working", "done", "declined"];
      const rows = await tx.dataRequest.findMany({
        where: { schoolId: c.who.schoolId, status: { in: status } },
        orderBy: { createdAt: q.status === "open" ? "asc" : "desc" },
        take: 200,
        include: INCLUDE,
      });
      return rows.map(view);
    });
  }

  private async one(c: SchoolCtx, id: string): Promise<DataRequestView> {
    const r = await this.run(c, (tx) => tx.dataRequest.findFirst({ where: { id, schoolId: c.who.schoolId }, include: INCLUDE }));
    if (!r) throw Errors.notFound("Request");
    return view(r);
  }

  private async find(tx: Tx, c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Request");
    const r = await tx.dataRequest.findFirst({
      where: { id, schoolId: c.who.schoolId },
      include: { student: { select: { name: true, admissionNo: true, status: true, erasedAt: true } } },
    });
    if (!r) throw Errors.notFound("Request");
    if (r.status === "done" || r.status === "declined") throw Errors.conflict("REQUEST_CLOSED", "This request has already been answered.");
    return r;
  }

  /** A correction made (or any request declined), with the school's reply to the family. */
  async answer(c: SchoolCtx, id: string, action: "done" | "decline", reply: string | undefined): Promise<DataRequestView> {
    await this.run(c, async (tx) => {
      const r = await this.find(tx, c, id);
      if (r.status === "working") throw Errors.conflict("COPY_BEING_MADE", "The copy is being made. It will be ready in a minute or two.");
      if (action === "done" && r.kind === "copy") throw Errors.conflict("MAKE_THE_COPY", "Make the copy instead: the family is told when it is ready.");
      if (action === "done" && r.kind === "erase")
        throw Errors.conflict("ERASE_INSTEAD", "Delete the details from this request instead, after checking what is kept.");
      if (action === "decline" && !reply) throw Errors.validation("Tell the family why, in a sentence they will read in the app.");
      const text = reply || "Corrected. Thank you for telling us.";
      const by = await this.actor(tx, c);
      await tx.dataRequest.update({
        where: { id: r.id },
        data: { status: action === "done" ? "done" : "declined", reply: text, handledByName: by, handledAt: new Date() },
      });
      await auditBy(tx, c, {
        action: action === "done" ? "privacy.answer" : "privacy.decline",
        entity: "data_request",
        entityId: r.id,
        subject: r.student.name,
        after: { kind: DATA_REQUEST_KINDS[r.kind].label, reply: text },
      });
      await this.tell(tx, c.who.schoolId, r.requestedById, r.id, {
        title: action === "done" ? `Your request about ${firstName(r.student.name)}: done` : `Your request about ${firstName(r.student.name)}: declined`,
        body: text,
      });
    });
    return this.one(c, id);
  }

  /** Make a family's copy: the worker writes the ZIP and tells the family it is ready. */
  async makeCopy(c: SchoolCtx, id: string): Promise<DataRequestView> {
    await this.run(c, async (tx) => {
      const r = await this.find(tx, c, id);
      if (r.kind !== "copy") throw Errors.conflict("NOT_A_COPY", "Only a request for a copy can be made into one.");
      if (r.status === "working") return;
      await tx.dataRequest.update({ where: { id: r.id }, data: { status: "working", error: null, handledByName: await this.actor(tx, c) } });
      await auditBy(tx, c, { action: "privacy.copy", entity: "data_request", entityId: r.id, subject: r.student.name });
    });
    await this.jobs.add("bulk", DATA_COPY_JOB, { schoolId: c.who.schoolId, requestId: id } satisfies CopyJob, {
      jobId: `data-copy-${id}-${Date.now()}`,
      attempts: 2,
    });
    return this.one(c, id);
  }

  /** Make the ZIP. Runs in the worker; on failure the request goes back to waiting with the error. */
  async runCopy(schoolId: string, requestId: string) {
    const r = await this.db.school(schoolId, (tx) => tx.dataRequest.findFirst({ where: { id: requestId, schoolId, status: "working" } }));
    if (!r) return { skipped: true };
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-copy-"));
    const zipPath = path.join(dir, "copy.zip");
    try {
      const copy = await this.db.school(schoolId, (tx) => gatherCopy(tx, schoolId, r.studentId, r.requestedById), { timeoutMs: 120_000 });
      await writeCopyZip(zipPath, copy, (key) => this.store.read(key));
      const { size } = await fs.stat(zipPath);
      const key = newKey(schoolId, "data-copy", "zip");
      await this.store.putFile(key, zipPath, "application/zip");
      await this.db.school(schoolId, async (tx) => {
        const name = `${copy.student.name} - ${copy.student.admissionNo.replace(/[\\/]/g, "-")} - data.zip`;
        const file = await tx.file.create({ data: { schoolId, key, purpose: "data-copy", name, contentType: "application/zip", size } });
        await tx.dataRequest.update({
          where: { id: requestId },
          data: { status: "done", fileId: file.id, handledAt: new Date(), expiresAt: new Date(Date.now() + DATA_COPY_KEEP_DAYS * 86_400_000), reply: null },
        });
        await this.tell(tx, schoolId, r.requestedById, requestId, {
          title: `Your copy of ${firstName(copy.student.name)}'s data is ready`,
          body: `Download it from Account, then Privacy, within ${DATA_COPY_KEEP_DAYS} days.`,
        });
      });
      this.log.log(`School ${schoolId}: data copy ${requestId} ready (${size} bytes, ${copy.files.length} files)`);
      return { size, files: copy.files.length };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.db.school(schoolId, (tx) => tx.dataRequest.update({ where: { id: requestId }, data: { status: "open", error: message.slice(0, 300) } }));
      throw e;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  /** Copies past their keep date are deleted (with their files). */
  async expireCopies() {
    const due = await this.report.query<{ school_id: string; id: string }>(
      "select school_id, id from data_requests where kind = 'copy' and status = 'done' and file_id is not null and expires_at < now() order by school_id limit 500",
    );
    for (const row of due) {
      const file = await this.db.school(row.school_id, async (tx) => {
        const r = await tx.dataRequest.findFirst({ where: { id: row.id, schoolId: row.school_id }, include: { file: true } });
        if (!r?.file) return null;
        await tx.file.update({ where: { id: r.file.id }, data: { deletedAt: new Date() } });
        await tx.dataRequest.update({ where: { id: r.id }, data: { fileId: null } });
        return r.file;
      });
      if (file) await this.store.remove(file.key).catch(() => undefined);
    }
    return { expired: due.length };
  }

  /* ------------------------------------------------------------ deletion */

  async erasePreview(c: SchoolCtx, id: string): Promise<ErasePreview> {
    return this.run(c, async (tx) => {
      const r = await this.find(tx, c, id);
      if (r.kind !== "erase") throw Errors.conflict("NOT_A_DELETION", "This request isn't for deletion.");
      const reason = blockErase(r.student);
      return { allowed: !reason, reason, removes: ERASE_REMOVES, keeps: ERASE_KEEPS };
    });
  }

  /**
   * Delete a child's personal details at the family's request, once they
   * have left. The admission number is typed to confirm. Parents with no
   * other child here lose the link and the account in this school; one with
   * no school left at all is made anonymous and signed out everywhere.
   */
  async erase(c: SchoolCtx, id: string, confirm: string, reply: string | undefined): Promise<DataRequestView> {
    const { files, parents, studentLogins } = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const r = await this.find(tx, c, id);
      if (r.kind !== "erase") throw Errors.conflict("NOT_A_DELETION", "This request isn't for deletion.");
      const blocked = blockErase(r.student);
      if (blocked) throw Errors.conflict("CANNOT_ERASE", blocked);
      if (confirm.trim().toUpperCase() !== r.student.admissionNo.toUpperCase())
        throw Errors.validation(`Type the admission number, ${r.student.admissionNo}, to confirm.`);

      const s = await tx.student.findFirstOrThrow({
        where: { schoolId, id: r.studentId },
        include: { photo: true, documents: { include: { file: true } }, reportCards: { include: { file: true } }, guardians: true },
      });
      const fileIds = [s.photo?.id, ...s.documents.map((d) => d.fileId), ...s.reportCards.map((x) => x.fileId)].filter((x): x is string => Boolean(x));
      const files = await tx.file.findMany({ where: { schoolId, id: { in: fileIds }, deletedAt: null }, select: { id: true, key: true } });

      await tx.student.update({
        where: { id: s.id },
        data: {
          name: "Removed student",
          gender: null,
          dateOfBirth: null,
          bloodGroup: null,
          category: null,
          religion: null,
          motherTongue: null,
          address: null,
          previousSchool: null,
          leftReason: null,
          photoFileId: null,
          erasedAt: new Date(),
        },
      });
      await tx.studentDocument.deleteMany({ where: { schoolId, studentId: s.id } });
      await tx.reportCard.deleteMany({ where: { schoolId, studentId: s.id } });
      await tx.feeFollowUp.deleteMany({ where: { schoolId, studentId: s.id } });
      await tx.feeReminder.deleteMany({ where: { schoolId, studentId: s.id } });
      // what families and the office wrote about the child often names them: it goes too
      await tx.dataRequest.updateMany({ where: { schoolId, studentId: s.id }, data: { details: null, reply: null } });
      if (files.length) await tx.file.updateMany({ where: { schoolId, id: { in: files.map((f) => f.id) } }, data: { deletedAt: new Date() } });

      // the family: links go; a parent with no other child here loses their place in the school
      await tx.studentGuardian.deleteMany({ where: { schoolId, studentId: s.id } });
      const parents: string[] = [];
      for (const g of s.guardians) {
        await syncParentAccess(tx, schoolId, g.userId);
        const others = await tx.studentGuardian.count({ where: { schoolId, userId: g.userId } });
        if (others > 0) continue;
        await this.leaveSchool(tx, schoolId, g.userId, "parent");
        parents.push(g.userId);
      }
      // the child's own sign-in, if they had one
      const logins = await tx.studentLogin.findMany({ where: { schoolId, admissionNo: s.admissionNo }, select: { userId: true } });
      await tx.studentLogin.deleteMany({ where: { schoolId, admissionNo: s.admissionNo } });
      for (const l of logins) await this.leaveSchool(tx, schoolId, l.userId, "student");

      const text = reply || "Your child's details have been deleted. Fee receipts and the certificate register are kept, as the law requires.";
      await tx.dataRequest.update({
        where: { id: r.id },
        data: { status: "done", reply: text, handledByName: await this.actor(tx, c), handledAt: new Date() },
      });
      await auditBy(tx, c, {
        action: "privacy.erase",
        entity: "student",
        entityId: s.id,
        subject: `Removed student (${s.admissionNo})`,
        after: { admissionNo: s.admissionNo, files: files.length, parentsRemoved: parents.length },
      });
      return { files, parents, studentLogins: logins.map((l) => l.userId) };
    });

    for (const f of files) await this.store.remove(f.key).catch(() => undefined);
    // people left with no school at all are made anonymous and signed out everywhere
    for (const userId of [...parents, ...studentLogins]) await this.forgetIfAlone(userId);
    return this.one(c, id);
  }

  /** A parent's or student's membership here goes, with what the app kept for them in this school. */
  private async leaveSchool(tx: Tx, schoolId: string, userId: string, roleKey: "parent" | "student") {
    const ms = await tx.membership.findMany({ where: { schoolId, userId, role: { key: roleKey } }, select: { id: true } });
    if (!ms.length) return;
    await tx.refreshToken.deleteMany({ where: { schoolId, membershipId: { in: ms.map((m) => m.id) } } });
    await tx.membership.deleteMany({ where: { schoolId, id: { in: ms.map((m) => m.id) } } });
    const stillHere = await tx.membership.count({ where: { schoolId, userId } });
    if (stillHere > 0) return;
    await tx.notification.deleteMany({ where: { schoolId, userId } });
    await tx.notificationPref.deleteMany({ where: { schoolId, userId } });
    await tx.noticeReceipt.deleteMany({ where: { schoolId, userId } });
  }

  private async forgetIfAlone(userId: string) {
    await this.db.user(userId, async (tx) => {
      const elsewhere = await tx.membership.count({ where: { userId } });
      if (elsewhere > 0) return;
      await tx.pushDevice.deleteMany({ where: { userId } });
      await tx.user.update({ where: { id: userId }, data: { name: "Removed person", phone: null, email: null, passwordHash: null, active: false } });
    });
  }

  /* ------------------------------------------------------------ helpers */

  private actor(tx: Tx, c: SchoolCtx) {
    return tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } }).then((u) => u.name);
  }

  /** The family's inbox: their request was answered (pushes go as notices). */
  private async tell(tx: Tx, schoolId: string, userId: string, requestId: string, m: { title: string; body: string }) {
    const member = await tx.membership.count({ where: { schoolId, userId, status: "active" } });
    if (!member) return;
    const ids = await this.notify.inbox(tx, schoolId, [
      { userId, category: "notice", title: m.title, body: m.body, data: { kind: "data_request", requestId } },
    ]);
    await this.notify.queue({ schoolId, notificationIds: ids, kind: "notice" });
  }
}

const INCLUDE = {
  student: { select: { id: true, name: true, admissionNo: true, status: true, erasedAt: true } },
  requestedBy: { select: { id: true, name: true, phone: true } },
  file: { select: { deletedAt: true } },
} as const;

type Row = {
  id: string;
  kind: DataRequestKind;
  status: DataRequestStatus;
  details: string | null;
  reply: string | null;
  handledByName: string | null;
  handledAt: Date | null;
  createdAt: Date;
  expiresAt: Date | null;
  error: string | null;
  student: { id: string; name: string; admissionNo: string; status: string; erasedAt: Date | null };
  requestedBy: { id: string; name: string; phone: string | null };
  file: { deletedAt: Date | null } | null;
};

function view(r: Row): DataRequestView {
  const live = Boolean(r.file && !r.file.deletedAt && (!r.expiresAt || r.expiresAt > new Date()));
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    student: { id: r.student.id, name: r.student.name, admissionNo: r.student.admissionNo, status: r.student.status, erased: Boolean(r.student.erasedAt) },
    requestedBy: r.requestedBy,
    details: r.details,
    reply: r.reply,
    handledBy: r.handledByName,
    handledAt: r.handledAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    copyReady: r.kind === "copy" && r.status === "done" && live,
    expiresAt: r.expiresAt?.toISOString() ?? null,
    error: r.error,
  };
}

/** Why a child's details can't be deleted yet, or null. */
function blockErase(s: { name: string; status: string; erasedAt: Date | null }) {
  if (s.erasedAt) return "This child's details have already been deleted.";
  if (s.status === "active")
    return `${s.name} is still studying here, and the school needs these records while they do. Mark them as left (or issue a transfer certificate) first, or decline with a reason.`;
  return null;
}

function readContact(raw: unknown): PrivacyContact | null {
  const r = PrivacyContact.safeParse(raw);
  return r.success ? r.data : null;
}
