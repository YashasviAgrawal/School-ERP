import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  CERTIFICATE_LABEL,
  CERTIFICATE_PREFIX,
  OPEN_REQUEST,
  REQUEST_KIND_INFO,
  REQUEST_STATUS_LABEL,
  type CertificateKind,
  type CertificateLink,
  type CertificatePage,
  type CertificateStatus,
  type CertificateView,
  type IssueCertificate,
  sectionLabel,
  todayIn,
} from "@erp/contracts";
import type { Prisma } from "@erp/db";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { DB, type Db, type Tx } from "../db/db.module";
import { newKey } from "../files/keys";
import { letterheadOf } from "../files/pdf-kit";
import { listWorkbook } from "./excel";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { NotifyService } from "../notify/notify.service";
import { processor } from "../jobs/processors";
import { currentSession } from "../academics/academics.service";
import { type CertificateDetails, certificatePdf } from "./certificate-pdf";
import { syncParentAccess } from "./guardians";
import { switchOffSignIn } from "./student-sign-in";

export const CERTIFICATE_JOB = "certificate";
type CertificateJob = { schoolId: string; certificateId: string };
type Issue = Extract<IssueCertificate, { kind: string }> & { promotion?: "yes" | "no" | "na" };

const include = {
  student: { select: { name: true, admissionNo: true } },
  session: { select: { name: true } },
} satisfies Prisma.CertificateInclude;
type Row = Prisma.CertificateGetPayload<{ include: typeof include }>;

const notReady = (status: string, error: string | null) =>
  status === "failed"
    ? new AppError("CERTIFICATE_FAILED", `The PDF couldn't be made${error ? ` (${error})` : ""}. Try making it again.`, 409)
    : new AppError("CERTIFICATE_NOT_READY", "The PDF is being made. It will be ready in a moment.", 409);

/**
 * Bonafide, transfer and character certificates. Issuing one numbers it,
 * keeps what it says, and queues its PDF for the worker; a TC also marks the
 * student as gone (and closes their parents' access when it was their last
 * child here). A certificate is never edited: a wrong one is cancelled (its
 * PDF is stamped CANCELLED) and issued again.
 */
@Injectable()
export class CertificatesService implements OnModuleInit {
  private readonly log = new Logger("Certificates");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    processor("pdf", CERTIFICATE_JOB, (job) => {
      const d = job.data as CertificateJob;
      return this.render(d.schoolId, d.certificateId);
    });
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private async view(tx: Tx, schoolId: string, r: Row): Promise<CertificateView> {
    const d = r.details as Partial<CertificateDetails>;
    return {
      id: r.id,
      kind: r.kind,
      number: r.number,
      studentId: r.studentId,
      studentName: r.student.name,
      admissionNo: r.student.admissionNo,
      classLabel: d.classLabel ?? null,
      purpose: r.purpose,
      details: r.details as Record<string, unknown>,
      status: r.status as CertificateStatus,
      error: r.error,
      issuedAt: r.issuedAt.toISOString(),
      issuedBy: r.issuedByName,
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
      cancelReason: r.cancelReason,
    };
  }

  private async find(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Certificate");
    const r = await tx.certificate.findFirst({ where: { id, schoolId }, include });
    if (!r) throw Errors.notFound("Certificate");
    return r;
  }

  /** The next number in the kind's series for the year: TC/2026-27/0007 (skipping any already used). */
  private async nextNumber(tx: Tx, schoolId: string, kind: CertificateKind, yearName: string) {
    const key = `certificate:${kind}:${yearName}`;
    for (;;) {
      const s = await tx.numberSeries.upsert({
        where: { schoolId_key: { schoolId, key } },
        create: { schoolId, key, next: 2 },
        update: { next: { increment: 1 } },
      });
      const number = `${CERTIFICATE_PREFIX[kind]}/${yearName}/${String(s.next - 1).padStart(4, "0")}`;
      if (!(await tx.certificate.findFirst({ where: { schoolId, number }, select: { id: true } }))) return number;
    }
  }

  private queue(schoolId: string, certificateId: string) {
    return this.jobs.add("pdf", CERTIFICATE_JOB, { schoolId, certificateId } satisfies CertificateJob, { jobId: `certificate-${certificateId}-${Date.now()}` });
  }

  /* ------------------------------------------------------------- issue */

  async issue(c: SchoolCtx, input: Issue): Promise<CertificateView> {
    const schoolId = c.who.schoolId;
    let told: string[] = [];
    const view = await this.run(c, async (tx) => {
      if (!UUID.test(input.studentId)) throw Errors.notFound("Student");
      const s = await tx.student.findFirst({
        where: { id: input.studentId, schoolId },
        include: {
          guardians: { include: { user: { select: { name: true } } }, orderBy: [{ primary: "desc" }, { createdAt: "asc" }] },
          enrolments: { include: { session: true, section: { include: { class: { include: { subjects: { include: { subject: true } } } } } } } },
        },
      });
      if (!s) throw Errors.notFound("Student");
      const year = await currentSession(tx, schoolId);
      const school = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
      const today = todayIn(school.timezone);
      // the latest year they were enrolled in (this year, or the last one for someone who has left)
      const e = [...s.enrolments].sort((a, b) => b.session.startsOn.getTime() - a.session.startsOn.getTime())[0] ?? null;

      if (input.kind === "bonafide" && s.status !== "active")
        throw Errors.conflict(
          "NOT_STUDYING",
          `${s.name} doesn't study here any more. A bonafide certificate is for current students; issue a character certificate instead.`,
        );
      if (input.kind === "transfer") {
        const tc = await tx.certificate.findFirst({ where: { schoolId, studentId: s.id, kind: "transfer", cancelledAt: null }, select: { number: true } });
        if (tc) throw Errors.conflict("TC_EXISTS", `${s.name} already has a transfer certificate (${tc.number}). Cancel it first to issue a new one.`);
        if (input.leftOn > today) throw Errors.validation("The leaving date can't be in the future.");
        if (s.admissionDate && input.leftOn < isoDay(s.admissionDate)!) throw Errors.validation("The leaving date is before the admission date.");
      }

      const by = (rel: string) => s.guardians.find((g) => g.relation === rel)?.user.name ?? null;
      const details: CertificateDetails = {
        name: s.name,
        admissionNo: s.admissionNo,
        gender: s.gender,
        dateOfBirth: isoDay(s.dateOfBirth),
        father: by("father"),
        mother: by("mother"),
        guardian: by("guardian"),
        classLabel: e ? sectionLabel(e.section.class.name, e.section.name) : null,
        sessionName: e?.session.name ?? year.name,
        admissionDate: isoDay(s.admissionDate),
        category: s.category,
      };
      if (input.kind === "bonafide") Object.assign(details, { purpose: input.purpose });
      if (input.kind === "character") Object.assign(details, { conduct: input.conduct, purpose: input.purpose ?? null, remarks: input.remarks ?? null });
      if (input.kind === "transfer")
        Object.assign(details, {
          conduct: input.conduct,
          leftOn: input.leftOn,
          reason: input.reason,
          appliedOn: input.appliedOn ?? null,
          promotion: input.promotion ?? "na",
          remarks: input.remarks ?? null,
          subjects: e ? e.section.class.subjects.map((x) => x.subject.name) : [],
        });

      const number = await this.nextNumber(tx, schoolId, input.kind, year.name);
      const me = await tx.user.findUnique({ where: { id: c.who.userId }, select: { name: true } });
      const cert = await tx.certificate.create({
        data: {
          schoolId,
          studentId: s.id,
          sessionId: year.id,
          kind: input.kind,
          number,
          purpose: "purpose" in input ? (input.purpose ?? null) : input.kind === "transfer" ? input.reason : null,
          details: details as unknown as Prisma.InputJsonValue,
          issuedBy: c.who.userId,
          issuedByName: me?.name ?? null,
        },
        include,
      });

      let statusChange: Record<string, unknown> | null = null;
      if (input.kind === "transfer") {
        // the student has left; parents keep access only for other children still here
        await tx.student.update({
          where: { id: s.id },
          data: { status: "tc_issued", leftOn: dayDate(input.leftOn), leftReason: s.leftReason ?? input.reason },
        });
        const current = s.enrolments.find((x) => x.sessionId === year.id);
        if (current && current.status !== "left") await tx.enrolment.update({ where: { id: current.id }, data: { status: "left" } });
        // a place already made for next year (year rollover) goes too
        await tx.enrolment.deleteMany({ where: { schoolId, studentId: s.id, session: { status: "upcoming" } } });
        for (const g of s.guardians) await syncParentAccess(tx, schoolId, g.userId);
        await switchOffSignIn(tx, schoolId, s.admissionNo, "student_left");
        statusChange = { before: s.status, after: "tc_issued" };
      }
      await auditBy(tx, c, {
        action: "certificate.issue",
        entity: "student",
        entityId: s.id,
        subject: s.name,
        after: { kind: input.kind, number, purpose: cert.purpose, ...(statusChange ? { status: statusChange } : {}) },
      });
      if (input.requestId) told = await this.resolveRequest(tx, c, input.requestId, s, { id: cert.id, kind: input.kind, number }, me?.name ?? "The office");
      return this.view(tx, schoolId, cert);
    });
    await this.queue(schoolId, view.id);
    if (told.length) await this.notify.queue({ schoolId, notificationIds: told, kind: "notice" });
    return view;
  }

  /**
   * A parent's certificate request, resolved with the certificate issued for
   * it (the office may issue another kind than was asked, say a character
   * certificate for a child who has left). The parent is told and downloads it
   * from the request in the app. Returns the notifications to send.
   */
  private async resolveRequest(
    tx: Tx,
    c: SchoolCtx,
    requestId: string,
    student: { id: string; name: string },
    cert: { id: string; kind: CertificateKind; number: string },
    by: string,
  ): Promise<string[]> {
    const schoolId = c.who.schoolId;
    if (!UUID.test(requestId)) throw Errors.notFound("Request");
    // two people at once: the second waits here, then sees the request resolved
    await tx.$queryRaw`select id from requests where id = ${requestId}::uuid and school_id = ${schoolId}::uuid for update`;
    const r = await tx.parentRequest.findFirst({
      where: { id: requestId, schoolId, kind: "certificate" },
      select: { id: true, studentId: true, status: true, raisedById: true, section: { select: { name: true, class: { select: { name: true } } } } },
    });
    if (!r) throw Errors.notFound("Request");
    if (r.studentId !== student.id) throw Errors.validation("This request is for another student. Issue the certificate for the child on the request.");
    if (!OPEN_REQUEST.includes(r.status))
      throw Errors.conflict("REQUEST_CLOSED", `This certificate request is already ${REQUEST_STATUS_LABEL[r.status].toLowerCase()}.`);
    const label = CERTIFICATE_LABEL[cert.kind];
    const line = `${label} ${cert.number} is ready. Download it from this request in the app.`;
    await tx.parentRequest.update({ where: { id: r.id }, data: { status: "resolved", decidedByName: by, decidedAt: new Date(), certificateId: cert.id } });
    await tx.requestComment.create({
      data: { schoolId, requestId: r.id, authorId: c.who.userId, authorName: by, fromSchool: true, body: line, status: "resolved" },
    });
    await auditBy(tx, c, {
      action: "request.resolve",
      entity: "request",
      entityId: r.id,
      subject: `${REQUEST_KIND_INFO.certificate.label} for ${student.name} (${sectionLabel(r.section.class.name, r.section.name)})`,
      before: { status: REQUEST_STATUS_LABEL[r.status] },
      after: { status: REQUEST_STATUS_LABEL.resolved, certificate: cert.number },
    });
    if (!r.raisedById) return [];
    const child = student.name.trim().split(/\s+/)[0] ?? student.name;
    return this.notify.inbox(tx, schoolId, [
      {
        userId: r.raisedById,
        category: "requests",
        title: `${child}'s ${label.toLowerCase()} is ready`,
        body: line,
        data: { requestId: r.id, studentId: student.id },
      },
    ]);
  }

  /* -------------------------------------------------------------- read */

  list(c: SchoolCtx, q: { studentId?: string; kind?: CertificateKind; q?: string; cursor?: string; limit: number }): Promise<CertificatePage> {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const where: Prisma.CertificateWhereInput = {
        schoolId,
        studentId: q.studentId,
        kind: q.kind,
        ...(q.q
          ? {
              OR: [
                { number: { contains: q.q, mode: "insensitive" } },
                { student: { name: { contains: q.q, mode: "insensitive" } } },
                { student: { admissionNo: { contains: q.q, mode: "insensitive" } } },
              ],
            }
          : {}),
      };
      const rows = await tx.certificate.findMany({
        where,
        include,
        orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      const more = rows.length > q.limit;
      const page = rows.slice(0, q.limit);
      return { items: await Promise.all(page.map((r) => this.view(tx, schoolId, r))), nextCursor: more ? page[page.length - 1]!.id : null };
    });
  }

  /** The register as Excel: the list's filters, every page (up to 5,000), newest first. */
  async export(c: SchoolCtx, q: { studentId?: string; kind?: CertificateKind; q?: string }) {
    const list = await this.list(c, { ...q, limit: 5000 });
    const school = await this.run(c, (tx) => tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }));
    const state = (r: CertificateView) =>
      r.cancelledAt ? "Cancelled" : r.status === "ready" ? "Issued" : r.status === "failed" ? "PDF not made" : "Making the PDF";
    const n = list.items.length;
    const data = await listWorkbook({
      sheet: "Certificates",
      school: school.name,
      timeZone: school.timezone,
      columns: [
        { header: "Issued", width: 18, type: "datetime" },
        { header: "Number", width: 16 },
        { header: "Certificate", width: 22 },
        { header: "Student", width: 22 },
        { header: "Admission no.", width: 14 },
        { header: "Class", width: 9 },
        { header: "For", width: 30 },
        { header: "Issued by", width: 20 },
        { header: "Status", width: 14 },
        { header: "Cancelled", width: 18, type: "datetime" },
        { header: "Why cancelled", width: 36 },
      ],
      rows: list.items.map((r) => [
        r.issuedAt,
        r.number,
        CERTIFICATE_LABEL[r.kind],
        r.studentName,
        r.admissionNo,
        r.classLabel,
        r.purpose,
        r.issuedBy,
        state(r),
        r.cancelledAt,
        r.cancelReason,
      ]),
      note: `${n} ${n === 1 ? "certificate" : "certificates"}${q.kind ? `, ${CERTIFICATE_LABEL[q.kind].toLowerCase()}s only` : ""}${q.q ? `, matching "${q.q}"` : ""}.`,
    });
    return { data, fileName: "Certificates.xlsx" };
  }

  get(c: SchoolCtx, id: string): Promise<CertificateView> {
    return this.run(c, async (tx) => this.view(tx, c.who.schoolId, await this.find(tx, c.who.schoolId, id)));
  }

  /** A five-minute link to open the PDF. */
  async url(c: SchoolCtx, id: string): Promise<CertificateLink> {
    const r = await this.run(c, async (tx) => {
      const r = await this.find(tx, c.who.schoolId, id);
      const file = r.fileId ? await tx.file.findFirst({ where: { id: r.fileId, schoolId: c.who.schoolId, deletedAt: null } }) : null;
      return { ...r, file };
    });
    if (r.status !== "ready" || !r.file) throw notReady(r.status, r.error);
    const seconds = 5 * 60;
    const url = await this.store.signDownload(r.file.key, { fileName: r.file.name, inline: true, expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  /* ------------------------------------------------------------ change */

  /** Cancel a certificate issued in error; its PDF is made again with CANCELLED across it. A TC's student stays marked as gone. */
  async cancel(c: SchoolCtx, id: string, reason: string): Promise<CertificateView> {
    const schoolId = c.who.schoolId;
    const view = await this.run(c, async (tx) => {
      const r = await this.find(tx, schoolId, id);
      if (r.cancelledAt) throw Errors.conflict("ALREADY_CANCELLED", `${r.number} is already cancelled.`);
      const saved = await tx.certificate.update({
        where: { id: r.id },
        data: { cancelledAt: new Date(), cancelReason: reason, status: "queued", error: null },
        include,
      });
      await auditBy(tx, c, {
        action: "certificate.cancel",
        entity: "student",
        entityId: r.studentId,
        subject: r.student.name,
        before: { number: r.number },
        after: { kind: r.kind, number: r.number, reason },
      });
      return this.view(tx, schoolId, saved);
    });
    await this.queue(schoolId, view.id);
    return view;
  }

  /** Make the PDF again after it failed. */
  async retry(c: SchoolCtx, id: string): Promise<CertificateView> {
    const schoolId = c.who.schoolId;
    const view = await this.run(c, async (tx) => {
      const r = await this.find(tx, schoolId, id);
      if (r.status !== "failed") throw Errors.conflict("NOT_FAILED", r.status === "ready" ? "The PDF is ready." : "The PDF is already being made.");
      return this.view(tx, schoolId, await tx.certificate.update({ where: { id: r.id }, data: { status: "queued", error: null }, include }));
    });
    await this.queue(schoolId, view.id);
    return view;
  }

  /* ------------------------------------------------------------ worker */

  /** Make the certificate's PDF and keep it in the school's files. Runs in the worker. */
  async render(schoolId: string, certificateId: string) {
    const loaded = await this.db.school(schoolId, async (tx) => {
      const r = await tx.certificate.findFirst({ where: { id: certificateId, schoolId } });
      if (!r) return null;
      const school = await tx.school.findUniqueOrThrow({
        where: { id: schoolId },
        select: { name: true, board: true, address: true, contact: true, brand: true, timezone: true },
      });
      return { r, school };
    });
    if (!loaded) return { skipped: true };
    const { r, school } = loaded;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-cert-"));
    try {
      const pdf = await certificatePdf({
        kind: r.kind,
        number: r.number,
        // the day in the school's own time, not UTC
        issuedOn: todayIn(school.timezone, r.issuedAt),
        issuedBy: r.issuedByName,
        details: r.details as unknown as CertificateDetails,
        school: await letterheadOf(this.store, school),
        cancelled: Boolean(r.cancelledAt),
      });
      const file = path.join(dir, "certificate.pdf");
      await fs.writeFile(file, pdf);
      const key = newKey(schoolId, "certificate", "pdf");
      await this.store.putFile(key, file, "application/pdf");
      await this.db.school(schoolId, async (tx) => {
        const f = await tx.file.create({
          data: {
            schoolId,
            key,
            purpose: "certificate",
            name: `${r.number.replace(/\//g, "-")}.pdf`,
            contentType: "application/pdf",
            size: pdf.length,
            replacesId: r.fileId,
          },
        });
        if (r.fileId) await tx.file.update({ where: { id: r.fileId }, data: { deletedAt: new Date() } });
        await tx.certificate.update({ where: { id: r.id }, data: { status: "ready", fileId: f.id, error: null } });
      });
      this.log.log(`School ${schoolId}: certificate ${r.number} ready (${pdf.length} bytes)`);
      return { size: pdf.length };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.db.school(schoolId, (tx) => tx.certificate.update({ where: { id: r.id }, data: { status: "failed", error: message.slice(0, 300) } }));
      throw e;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
}
