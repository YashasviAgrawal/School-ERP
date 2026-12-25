import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import {
  NO_CREDIT,
  type CollectBody,
  type DuesList,
  DuesQuery,
  type DuesRow,
  type FeeReceiptView,
  type FileLink,
  LateFineRule,
  type MyFees,
  NO_LATE_FINE,
  PAYMENT_MODE_LABEL,
  type PayLine,
  type PaymentMode,
  type ReceiptList,
  type ReceiptRow,
  type StudentConcessionsBody,
  type StudentFees,
  type StudentHeadsBody,
  type WaiveFineBody,
  addDays,
  allocate,
  amountFor,
  concessionText,
  lateFineText,
  rupees,
  sectionLabel,
} from "@erp/contracts";
import type { z } from "zod";
import { currentSession } from "../academics/academics.service";
import { can } from "../auth/access";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID, auditBy, dayDate, isoDay } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, type Tx } from "../db/db.module";
import { newKey } from "../files/keys";
import { letterheadOf } from "../files/pdf-kit";
import { FILE_STORE, type FileStore } from "../files/store";
import { JobsService } from "../jobs/jobs.service";
import { processor } from "../jobs/processors";
import { NotifyService } from "../notify/notify.service";
import { type Cell, type Column, listWorkbook } from "../people/excel";
import { familyYear, myStudent } from "../timetable/family";
import { familyFees, firstName, parentsOf, schoolToday } from "./common";
import { studentCredit } from "./credits";
import { type SessionRow, type StudentDuesRow, lateFineOf, loadDues, studentDues } from "./dues";
import { liveProvider } from "./gateway";
import { receiptPdf } from "./receipt-pdf";

export const RECEIPT_JOB = "fee-receipt";
type ReceiptJob = { schoolId: string; receiptId: string };

/** What the parents' "fee received" message needs once the receipt has committed. */
export type ReceiptNotice = { schoolId: string; receiptId: string; notificationIds: string[]; text: string; params: string[] };

export type ReceiptQuery = {
  from?: string;
  to?: string;
  mode?: PaymentMode;
  status?: "paid" | "cancelled";
  source?: "counter" | "online";
  classId?: string;
  q?: string;
  cursor?: string;
  limit?: number;
};

const notReady = (status: string) =>
  status === "failed"
    ? new AppError("RECEIPT_FAILED", "The receipt PDF couldn't be made. Ask the school office to make it again.", 409)
    : new AppError("RECEIPT_NOT_READY", "The receipt is being made. It will be ready in a moment.", 409);

/**
 * Fees day to day (Module 10): a student's fees, the counter taking money
 * (cash, UPI, card, cheque, bank) with a numbered receipt, receipts made as
 * PDFs by the worker, cancelling one with a reason (it keeps its number),
 * letting a late fine go, the heads and concessions one student has, the
 * list of who owes what, and the family's view in the app.
 */
@Injectable()
export class FeesService implements OnModuleInit {
  private readonly log = new Logger("Fees");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly store: FileStore,
    private readonly jobs: JobsService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    processor("pdf", RECEIPT_JOB, (job) => {
      const d = job.data as ReceiptJob;
      return this.render(d.schoolId, d.receiptId);
    });
  }

  private run<T>(c: SchoolCtx, fn: (tx: Tx) => Promise<T>) {
    return this.db.school(c.who.schoolId, fn, { userId: c.who.userId });
  }

  private actor(c: SchoolCtx, tx: Tx) {
    return tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } }).then((u) => u.name);
  }

  private async student(tx: Tx, schoolId: string, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Student");
    const s = await tx.student.findFirst({ where: { id, schoolId }, select: { id: true, name: true, admissionNo: true, status: true } });
    if (!s) throw Errors.notFound("Student");
    return s;
  }

  // -------------------------------------------------------------------------
  // Receipts: numbers, recording, the parents' message, the PDF
  // -------------------------------------------------------------------------

  /** The next number for the year, e.g. R/2026-27/00042, taken under a row lock; it rolls back with the payment. */
  private async nextNumber(tx: Tx, schoolId: string, session: { name: string }) {
    const settings = await tx.feeSettings.findUnique({ where: { schoolId }, select: { receiptPrefix: true } });
    const prefix = settings?.receiptPrefix ?? "R";
    const key = `receipt:${session.name}`;
    for (;;) {
      const s = await tx.numberSeries.upsert({
        where: { schoolId_key: { schoolId, key } },
        create: { schoolId, key, next: 2 },
        update: { next: { increment: 1 } },
      });
      const number = `${prefix}/${session.name}/${String(s.next - 1).padStart(5, "0")}`;
      if (!(await tx.feeReceipt.findFirst({ where: { schoolId, number }, select: { id: true } }))) return number;
    }
  }

  /**
   * Every receipt, from the counter or online, is written here: its number,
   * its lines, the audit entry and the parents' inbox message. Returns what to
   * queue once the transaction commits.
   */
  async record(
    tx: Tx,
    p: {
      schoolId: string;
      session: SessionRow;
      studentId: string;
      lines: PayLine[];
      mode: PaymentMode;
      reference?: string | null;
      paidOn: string;
      source: "counter" | "online";
      note?: string | null;
      by: { membershipId: string | null; name: string };
      audit: (e: { action: string; entity: string; entityId: string; subject: string; after: Record<string, unknown> }) => Promise<unknown>;
    },
  ): Promise<{ receipt: { id: string; number: string; amount: number }; notice: ReceiptNotice | null }> {
    const lines = p.lines.filter((l) => l.amount > 0);
    const amount = lines.reduce((s, l) => s + l.amount, 0);
    if (amount <= 0) throw Errors.validation("Nothing to receive.");
    const number = await this.nextNumber(tx, p.schoolId, p.session);
    const r = await tx.feeReceipt.create({
      data: {
        schoolId: p.schoolId,
        sessionId: p.session.id,
        studentId: p.studentId,
        number,
        amount,
        mode: p.mode,
        reference: p.reference?.trim() || null,
        paidOn: dayDate(p.paidOn)!,
        source: p.source,
        note: p.note?.trim() || null,
        collectedBy: p.by.membershipId,
        collectedByName: p.by.name,
      },
      select: { id: true, number: true, amount: true, student: { select: { name: true } } },
    });
    // Composite (school_id, …) relations: lines carry school_id themselves, so they are written on their own.
    await tx.feeReceiptLine.createMany({
      data: lines.map((l) => ({ schoolId: p.schoolId, receiptId: r.id, instalmentId: l.instalmentId, headId: l.headId, amount: l.amount })),
    });
    await p.audit({
      action: "fees.receipt",
      entity: "fee_receipt",
      entityId: r.id,
      subject: r.student.name,
      after: { number, amount, mode: PAYMENT_MODE_LABEL[p.mode], paidOn: p.paidOn, source: p.source },
    });
    const parents = (await parentsOf(tx, p.schoolId, [p.studentId])).get(p.studentId) ?? [];
    const school = await tx.school.findUniqueOrThrow({ where: { id: p.schoolId }, select: { name: true } });
    const ids = parents.length
      ? await this.notify.inbox(
          tx,
          p.schoolId,
          parents.map((userId) => ({
            userId,
            category: "fees",
            title: `Fee received: ${rupees(amount)} for ${firstName(r.student.name)}`,
            body: `Receipt ${number} · ${PAYMENT_MODE_LABEL[p.mode]}. Thank you. The receipt is in the app under Fees.`,
            data: { kind: "fee_receipt", receiptId: r.id, studentId: p.studentId },
          })),
        )
      : [];
    return {
      receipt: { id: r.id, number: r.number, amount: r.amount },
      notice: ids.length
        ? {
            schoolId: p.schoolId,
            receiptId: r.id,
            notificationIds: ids,
            text: `${school.name} received Rs ${amount} for ${r.student.name}. Receipt ${number}. Thank you.`,
            params: [school.name, rupees(amount), r.student.name, number],
          }
        : null,
    };
  }

  /** After the receipt commits: make its PDF and send the parents' message. */
  async afterReceipt(schoolId: string, receiptId: string, notice: ReceiptNotice | null) {
    await this.queuePdf(schoolId, receiptId);
    if (notice)
      await this.notify.queue({
        schoolId,
        notificationIds: notice.notificationIds,
        kind: "receipt",
        sms: { text: notice.text, dltTemplateId: env().SMS_DLT_RECEIPT_TEMPLATE_ID },
        whatsapp: { template: env().WHATSAPP_RECEIPT_TEMPLATE, params: notice.params },
      });
  }

  /** Queue a receipt's PDF; also used by the reconcile job for receipts whose job was lost. */
  queuePdf(schoolId: string, receiptId: string) {
    return this.jobs.add("pdf", RECEIPT_JOB, { schoolId, receiptId } satisfies ReceiptJob, { jobId: `fee-receipt-${receiptId}-${Date.now()}` });
  }

  /** Make one receipt's PDF and keep it in the school's files. Runs in the worker. */
  async render(schoolId: string, receiptId: string) {
    const data = await this.db.school(schoolId, async (tx) => {
      const r = await tx.feeReceipt.findFirst({
        where: { id: receiptId, schoolId },
        include: {
          session: { select: { name: true } },
          student: {
            select: {
              name: true,
              admissionNo: true,
              guardians: { orderBy: [{ primary: "desc" }, { createdAt: "asc" }], take: 1, select: { user: { select: { name: true } } } },
            },
          },
          lines: { include: { instalment: { select: { name: true, dueOn: true } }, head: { select: { name: true, position: true } } } },
        },
      });
      if (!r) return null;
      const enrolment = await tx.enrolment.findFirst({
        where: { schoolId, studentId: r.studentId, sessionId: r.sessionId },
        select: { section: { select: { name: true, class: { select: { name: true } } } } },
      });
      const school = await tx.school.findUniqueOrThrow({
        where: { id: schoolId },
        select: { name: true, board: true, address: true, contact: true, brand: true },
      });
      return { r, enrolment, school };
    });
    if (!data) return { skipped: true };
    const { r, enrolment, school } = data;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "erp-receipt-"));
    try {
      const lines = [...r.lines]
        .sort((a, b) => a.instalment.dueOn.getTime() - b.instalment.dueOn.getTime() || (a.head?.position ?? 1e6) - (b.head?.position ?? 1e6))
        .map((l) => ({ instalment: l.instalment.name, head: l.head?.name ?? "Late fine", amount: l.amount }));
      const pdf = await receiptPdf({
        school: await letterheadOf(this.store, school),
        number: r.number,
        paidOn: isoDay(r.paidOn)!,
        session: r.session.name,
        student: {
          name: r.student.name,
          admissionNo: r.student.admissionNo,
          section: enrolment ? sectionLabel(enrolment.section.class.name, enrolment.section.name) : null,
          parent: r.student.guardians[0]?.user.name ?? null,
        },
        lines,
        amount: r.amount,
        mode: r.mode,
        reference: r.reference,
        source: r.source as "counter" | "online",
        collectedByName: r.collectedByName,
        note: r.note,
        cancelled: r.status === "cancelled" ? { on: isoDay(r.cancelledAt)!, reason: r.cancelReason ?? "", byName: r.cancelledByName } : null,
      });
      const file = path.join(dir, `${r.id}.pdf`);
      await fs.writeFile(file, pdf);
      const key = newKey(schoolId, "fee-receipt", "pdf");
      await this.store.putFile(key, file, "application/pdf");
      const name = `Receipt ${r.number} - ${r.student.name}.pdf`.replace(/\//g, "-").replace(/[^A-Za-z0-9 ._-]/g, "");
      await this.db.school(schoolId, async (tx) => {
        const f = await tx.file.create({
          data: { schoolId, key, purpose: "fee-receipt", name, contentType: "application/pdf", size: pdf.length, replacesId: r.fileId },
        });
        if (r.fileId) await tx.file.update({ where: { id: r.fileId }, data: { deletedAt: new Date() } });
        await tx.feeReceipt.update({ where: { id: r.id }, data: { fileStatus: "ready", fileId: f.id } });
      });
      return { ready: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.warn(`School ${schoolId}: receipt ${receiptId} PDF failed: ${message}`);
      await this.db.school(schoolId, (tx) => tx.feeReceipt.update({ where: { id: receiptId }, data: { fileStatus: "failed" } }));
      return { ready: false };
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  // -------------------------------------------------------------------------
  // The counter
  // -------------------------------------------------------------------------

  /** Take money at the counter for the chosen instalments: oldest first, each instalment's heads then its fine. */
  async collect(c: SchoolCtx, b: CollectBody & { mode: PaymentMode; instalmentIds: string[] }): Promise<FeeReceiptView> {
    if (b.waiveFine && !can(c.who, "fees.waive")) throw Errors.forbidden("let late fines go");
    const done = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, b.studentId);
      const session = await currentSession(tx, schoolId);
      const today = await schoolToday(tx, schoolId);
      if (b.paidOn > today) throw Errors.validation("The payment date can't be in the future.");
      if (b.paidOn < addDays(isoDay(session.startsOn)!, -90)) throw Errors.validation("That date is before this year's fees. Pick the day the money came in.");
      const row = await studentDues(tx, schoolId, session, st.id, b.paidOn);
      if (!row || !row.dues.instalments.length) throw Errors.validation(`${st.name} has no fees set for ${session.name} yet.`);
      const pick = new Set(b.instalmentIds);
      const chosen = row.dues.instalments.filter((d) => pick.has(d.id));
      if (chosen.length !== pick.size) throw Errors.validation("Pick instalments from this student's fees.");
      if (chosen.every((d) => d.status === "paid")) throw Errors.validation("The chosen instalments are already paid.");
      const name = await this.actor(c, tx);
      const skip = new Set<string>();
      let waived = 0;
      if (b.waiveFine) {
        for (const d of chosen) {
          if (d.fine.owed <= 0) continue;
          waived += d.fine.owed;
          await tx.feeWaiver.create({
            data: { schoolId, studentId: st.id, instalmentId: d.id, amount: d.fine.owed, reason: b.waiveFine.reason, waivedByName: name },
          });
          await auditBy(tx, c, {
            action: "fees.fine_waive",
            entity: "student",
            entityId: st.id,
            subject: st.name,
            after: { instalment: d.name, amount: d.fine.owed, reason: b.waiveFine.reason },
          });
          skip.add(d.id);
        }
      }
      const max = amountFor(row.dues, b.instalmentIds, skip);
      if (b.amount > max) throw Errors.validation(`That is more than the ${rupees(max)} due for the chosen instalments.`);
      const { lines, left } = allocate(row.dues, b.instalmentIds, b.amount, skip);
      if (left > 0 || !lines.length) throw Errors.validation("Nothing is due on the chosen instalments.");
      const r = await this.record(tx, {
        schoolId,
        session,
        studentId: st.id,
        lines,
        mode: b.mode,
        reference: b.reference,
        paidOn: b.paidOn,
        source: "counter",
        // the receipt says so when a late fine was let go with it
        note: [b.note?.trim(), waived > 0 ? `Late fine of ${rupees(waived)} let go: ${b.waiveFine!.reason.trim()}` : ""].filter(Boolean).join(". ") || null,
        by: { membershipId: c.who.membershipId, name },
        audit: (e) => auditBy(tx, c, e),
      });
      return { ...r, view: await this.receiptTx(tx, c, r.receipt.id) };
    });
    await this.afterReceipt(c.who.schoolId, done.receipt.id, done.notice);
    return done.view;
  }

  // -------------------------------------------------------------------------
  // Receipts
  // -------------------------------------------------------------------------

  private rowOf(r: {
    id: string;
    number: string;
    amount: number;
    mode: PaymentMode;
    reference: string | null;
    paidOn: Date;
    source: string;
    status: "paid" | "cancelled";
    collectedByName: string;
    createdAt: Date;
    student: { id: string; name: string; admissionNo: string; enrolments: { section: { name: string; class: { name: string } } }[] };
  }): ReceiptRow {
    const e = r.student.enrolments[0];
    return {
      id: r.id,
      number: r.number,
      amount: r.amount,
      mode: r.mode,
      reference: r.reference,
      paidOn: isoDay(r.paidOn)!,
      source: r.source as "counter" | "online",
      status: r.status,
      student: {
        id: r.student.id,
        name: r.student.name,
        admissionNo: r.student.admissionNo,
        section: e ? sectionLabel(e.section.class.name, e.section.name) : null,
      },
      collectedByName: r.collectedByName,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private rowSelect(sessionId?: string) {
    return {
      id: true,
      number: true,
      amount: true,
      mode: true,
      reference: true,
      paidOn: true,
      source: true,
      status: true,
      collectedByName: true,
      createdAt: true,
      sessionId: true,
      student: {
        select: {
          id: true,
          name: true,
          admissionNo: true,
          enrolments: {
            ...(sessionId ? { where: { sessionId } } : {}),
            orderBy: { createdAt: "desc" as const },
            take: 1,
            select: { section: { select: { name: true, class: { select: { name: true } } } } },
          },
        },
      },
    } as const;
  }

  private async receiptTx(tx: Tx, c: SchoolCtx, id: string): Promise<FeeReceiptView> {
    const schoolId = c.who.schoolId;
    if (!UUID.test(id)) throw Errors.notFound("Receipt");
    const r = await tx.feeReceipt.findFirst({
      where: { id, schoolId },
      select: {
        ...this.rowSelect(),
        note: true,
        cancelledAt: true,
        cancelledByName: true,
        cancelReason: true,
        fileStatus: true,
        session: { select: { name: true } },
        lines: { select: { amount: true, instalment: { select: { name: true, dueOn: true } }, head: { select: { name: true, position: true } } } },
      },
    });
    if (!r) throw Errors.notFound("Receipt");
    const e = await tx.enrolment.findFirst({
      where: { schoolId, studentId: r.student.id, sessionId: r.sessionId },
      select: { section: { select: { name: true, class: { select: { name: true } } } } },
    });
    const row = this.rowOf({ ...r, student: { ...r.student, enrolments: e ? [e] : r.student.enrolments } });
    return {
      ...row,
      lines: [...r.lines]
        .sort((a, b) => a.instalment.dueOn.getTime() - b.instalment.dueOn.getTime() || (a.head?.position ?? 1e6) - (b.head?.position ?? 1e6))
        .map((l) => ({ instalment: l.instalment.name, head: l.head?.name ?? "Late fine", amount: l.amount })),
      note: r.note,
      cancelledAt: r.cancelledAt?.toISOString() ?? null,
      cancelledByName: r.cancelledByName,
      cancelReason: r.cancelReason,
      fileStatus: r.fileStatus as "queued" | "ready" | "failed",
      session: r.session.name,
      canCancel: r.status === "paid" && can(c.who, "fees.cancel"),
    };
  }

  receipt(c: SchoolCtx, id: string) {
    return this.run(c, (tx) => this.receiptTx(tx, c, id));
  }

  private async receiptWhere(tx: Tx, schoolId: string, q: ReceiptQuery) {
    const session = await currentSession(tx, schoolId);
    const text = q.q?.trim();
    return {
      session,
      where: {
        schoolId,
        ...(q.from || q.to
          ? { paidOn: { ...(q.from ? { gte: dayDate(q.from)! } : {}), ...(q.to ? { lte: dayDate(q.to)! } : {}) } }
          : { sessionId: session.id }),
        ...(q.mode ? { mode: q.mode } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.source ? { source: q.source } : {}),
        ...(q.classId && UUID.test(q.classId) ? { student: { enrolments: { some: { sessionId: session.id, section: { classId: q.classId } } } } } : {}),
        ...(text
          ? {
              OR: [
                { number: { contains: text, mode: "insensitive" as const } },
                { reference: { contains: text, mode: "insensitive" as const } },
                { student: { name: { contains: text, mode: "insensitive" as const } } },
                { student: { admissionNo: { contains: text, mode: "insensitive" as const } } },
              ],
            }
          : {}),
      },
    };
  }

  receipts(c: SchoolCtx, q: ReceiptQuery): Promise<ReceiptList> {
    return this.run(c, async (tx) => {
      const { session, where } = await this.receiptWhere(tx, c.who.schoolId, q);
      const limit = q.limit ?? 50;
      const [rows, totals, byMode] = await Promise.all([
        tx.feeReceipt.findMany({
          where: { ...where, ...(q.cursor && UUID.test(q.cursor) ? { id: { lt: q.cursor } } : {}) },
          orderBy: { id: "desc" },
          take: limit + 1,
          select: this.rowSelect(session.id),
        }),
        tx.feeReceipt.aggregate({
          where: { ...where, status: q.status === "cancelled" ? "cancelled" : "paid" },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        tx.feeReceipt.groupBy({
          by: ["mode"],
          where: { ...where, status: q.status === "cancelled" ? "cancelled" : "paid" },
          _sum: { amount: true },
          _count: { _all: true },
        }),
      ]);
      const page = rows.slice(0, limit);
      return {
        items: page.map((r) => this.rowOf(r)),
        nextCursor: rows.length > limit ? page[page.length - 1]!.id : null,
        totals: {
          count: totals._count._all,
          amount: totals._sum.amount ?? 0,
          byMode: byMode.map((m) => ({ mode: m.mode, amount: m._sum.amount ?? 0, count: m._count._all })).sort((a, b) => b.amount - a.amount),
        },
      };
    });
  }

  async exportReceipts(c: SchoolCtx, q: ReceiptQuery) {
    const { rows, school } = await this.run(c, async (tx) => {
      const { session, where } = await this.receiptWhere(tx, c.who.schoolId, q);
      const rows = await tx.feeReceipt.findMany({
        where,
        orderBy: [{ paidOn: "asc" }, { id: "asc" }],
        take: 20_000,
        select: { ...this.rowSelect(session.id), cancelReason: true },
      });
      const school = await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true } });
      return { rows, school };
    });
    const columns: Column[] = [
      { header: "Receipt no.", width: 20 },
      { header: "Date", width: 12, type: "date" },
      { header: "Admission no.", width: 14 },
      { header: "Student", width: 26 },
      { header: "Class", width: 10 },
      { header: "Amount (Rs)", width: 13, type: "number" },
      { header: "Mode", width: 14 },
      { header: "Reference", width: 18 },
      { header: "Counter or online", width: 16 },
      { header: "Received by", width: 20 },
      { header: "Status", width: 12 },
      { header: "Cancel reason", width: 30 },
    ];
    const out: Cell[][] = rows.map((r) => {
      const v = this.rowOf(r);
      return [
        v.number,
        v.paidOn,
        v.student.admissionNo,
        v.student.name,
        v.student.section,
        v.amount,
        PAYMENT_MODE_LABEL[v.mode],
        v.reference,
        v.source === "online" ? "Online" : "Counter",
        v.collectedByName,
        v.status === "paid" ? "Paid" : "Cancelled",
        r.cancelReason,
      ];
    });
    const paid = rows.filter((r) => r.status === "paid").reduce((s, r) => s + r.amount, 0);
    const data = await listWorkbook({
      sheet: "Receipts",
      columns,
      rows: out,
      school: school.name,
      note: `${rows.length} receipts. Received (not counting cancelled): Rs ${paid}.`,
    });
    return { data, fileName: `Fee receipts ${q.from ?? ""}${q.to ? ` to ${q.to}` : ""}.xlsx`.replace(/\s+\.xlsx$/, ".xlsx") };
  }

  /** Cancel a wrong receipt: it keeps its number, shows as cancelled, and what it paid is owed again. */
  async cancel(c: SchoolCtx, id: string, reason: string): Promise<FeeReceiptView> {
    const view = await this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      if (!UUID.test(id)) throw Errors.notFound("Receipt");
      const r = await tx.feeReceipt.findFirst({
        where: { id, schoolId },
        select: {
          id: true,
          number: true,
          amount: true,
          status: true,
          studentId: true,
          student: { select: { name: true } },
          session: { select: { id: true, name: true, startsOn: true, endsOn: true } },
        },
      });
      if (!r) throw Errors.notFound("Receipt");
      if (r.status === "cancelled") throw Errors.conflict("ALREADY_CANCELLED", `Receipt ${r.number} is already cancelled.`);
      // money it paid beyond the fees may already be refunded or carried into next year
      const today = await schoolToday(tx, schoolId);
      const overdrawn = async () => (await studentDues(tx, schoolId, r.session, r.studentId, today))?.dues.credit.overdrawn ?? 0;
      const before = await overdrawn();
      await tx.feeReceipt.update({
        where: { id: r.id },
        data: { status: "cancelled", cancelledAt: new Date(), cancelledByName: await this.actor(c, tx), cancelReason: reason, fileStatus: "queued" },
      });
      const after = await overdrawn();
      if (after > before)
        throw Errors.conflict(
          "CREDIT_SPENT",
          `${rupees(after - before)} it paid beyond the fees was refunded or carried into next year. Undo that on the student's fee page first.`,
        );
      await auditBy(tx, c, {
        action: "fees.receipt_cancel",
        entity: "fee_receipt",
        entityId: r.id,
        subject: r.student.name,
        after: { number: r.number, amount: r.amount, reason },
      });
      return this.receiptTx(tx, c, r.id);
    });
    await this.queuePdf(c.who.schoolId, view.id);
    return view;
  }

  /** Make a receipt's PDF again (after the letterhead changed, or when it failed). */
  async remake(c: SchoolCtx, id: string): Promise<FeeReceiptView> {
    const view = await this.run(c, async (tx) => {
      const v = await this.receiptTx(tx, c, id);
      await tx.feeReceipt.update({ where: { id: v.id }, data: { fileStatus: "queued" } });
      return { ...v, fileStatus: "queued" as const };
    });
    await this.queuePdf(c.who.schoolId, view.id);
    return view;
  }

  private async link(r: { fileStatus: string; file: { key: string; name: string | null; deletedAt: Date | null } | null }): Promise<FileLink> {
    if (r.fileStatus !== "ready" || !r.file || r.file.deletedAt) throw notReady(r.fileStatus);
    const seconds = 5 * 60;
    const url = await this.store.signDownload(r.file.key, { fileName: r.file.name ?? "Receipt.pdf", inline: true, expiresInSec: seconds });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  async receiptLink(c: SchoolCtx, id: string) {
    if (!UUID.test(id)) throw Errors.notFound("Receipt");
    const r = await this.run(c, (tx) =>
      tx.feeReceipt.findFirst({
        where: { id, schoolId: c.who.schoolId },
        select: { fileStatus: true, file: { select: { key: true, name: true, deletedAt: true } } },
      }),
    );
    if (!r) throw Errors.notFound("Receipt");
    return this.link(r);
  }

  /** A family's own receipt (any year), for a child of theirs. */
  async myReceiptLink(c: SchoolCtx, id: string) {
    familyFees(c);
    if (!UUID.test(id)) throw Errors.notFound("Receipt");
    const r = await this.run(c, async (tx) => {
      const r = await tx.feeReceipt.findFirst({
        where: { id, schoolId: c.who.schoolId },
        select: { studentId: true, sessionId: true, fileStatus: true, file: { select: { key: true, name: true, deletedAt: true } } },
      });
      if (!r) throw Errors.notFound("Receipt");
      try {
        await myStudent(tx, c, r.sessionId, r.studentId, { leavers: true });
      } catch {
        throw Errors.notFound("Receipt");
      }
      return r;
    });
    return this.link(r);
  }

  // -------------------------------------------------------------------------
  // One student: their fees, heads, concessions and late fines let go
  // -------------------------------------------------------------------------

  private async studentTx(tx: Tx, c: SchoolCtx, id: string): Promise<StudentFees> {
    const schoolId = c.who.schoolId;
    const st = await this.student(tx, schoolId, id);
    const session = await currentSession(tx, schoolId);
    const today = await schoolToday(tx, schoolId);
    const [row, enrolment, past, receipts, given, opted, waivers, reminders, followUps, guardians, heads, concessions] = await Promise.all([
      studentDues(tx, schoolId, session, st.id, today),
      tx.enrolment.findFirst({
        where: { schoolId, studentId: st.id, sessionId: session.id },
        select: { rollNo: true, section: { select: { name: true, classId: true, class: { select: { name: true } } } } },
      }),
      tx.enrolment.findMany({
        where: { schoolId, studentId: st.id, session: { startsOn: { lt: session.startsOn } } },
        orderBy: { session: { startsOn: "desc" } },
        take: 3,
        select: { session: { select: { id: true, name: true, startsOn: true, endsOn: true } } },
      }),
      tx.feeReceipt.findMany({ where: { schoolId, studentId: st.id }, orderBy: { id: "desc" }, take: 100, select: this.rowSelect(session.id) }),
      tx.feeStudentConcession.findMany({
        where: { schoolId, studentId: st.id, sessionId: session.id },
        select: { concessionId: true, note: true, grantedByName: true, concession: { select: { name: true, mode: true, value: true, headIds: true } } },
      }),
      tx.feeStudentHead.findMany({
        where: { schoolId, studentId: st.id, sessionId: session.id },
        select: { headId: true, amount: true, note: true, head: { select: { name: true, position: true } } },
        orderBy: { head: { position: "asc" } },
      }),
      tx.feeWaiver.findMany({
        where: { schoolId, studentId: st.id },
        orderBy: { createdAt: "desc" },
        select: { id: true, amount: true, reason: true, waivedByName: true, createdAt: true, instalment: { select: { name: true } } },
      }),
      tx.feeReminder.findMany({
        where: { schoolId, studentId: st.id },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, kind: true, amount: true, sentTo: true, sentByName: true, createdAt: true },
      }),
      tx.feeFollowUp.findMany({ where: { schoolId, studentId: st.id }, orderBy: { createdAt: "desc" }, take: 20 }),
      tx.studentGuardian.findMany({
        where: { schoolId, studentId: st.id },
        orderBy: [{ primary: "desc" }, { createdAt: "asc" }],
        select: { relation: true, primary: true, user: { select: { name: true, phone: true } } },
      }),
      tx.feeHead.findMany({ where: { schoolId, archivedAt: null, applies: "opted" }, orderBy: { position: "asc" }, select: { id: true, name: true } }),
      tx.feeConcession.findMany({
        where: { schoolId, archivedAt: null },
        orderBy: { name: "asc" },
        select: { id: true, name: true, mode: true, value: true, headIds: true },
      }),
    ]);
    const arrears: StudentFees["arrears"] = [];
    for (const p of past) {
      const d = await studentDues(tx, schoolId, p.session, st.id, today);
      if (d && d.dues.totals.due > 0) arrears.push({ session: p.session.name, due: d.dues.totals.due });
    }
    const allHeads = await tx.feeHead.findMany({ where: { schoolId }, select: { id: true, name: true } });
    const names = new Map(allHeads.map((h) => [h.id, h.name]));
    const credit = await studentCredit(tx, schoolId, st.id, session, row?.dues ?? null, today);
    const seesPhones = can(c.who, "guardians.view");
    const lateFine = await lateFineOf(tx, schoolId);
    return {
      student: {
        id: st.id,
        name: st.name,
        admissionNo: st.admissionNo,
        section: enrolment ? sectionLabel(enrolment.section.class.name, enrolment.section.name) : null,
        classId: enrolment?.section.classId ?? null,
        rollNo: enrolment?.rollNo ?? null,
        status: st.status,
      },
      session: { id: session.id, name: session.name },
      today,
      dues: row?.dues ?? {
        plan: "none",
        newAdmission: false,
        instalments: [],
        totals: { payable: 0, paid: 0, balance: 0, fineOwed: 0, overdue: 0, due: 0, advance: 0, concession: 0 },
        credit: NO_CREDIT,
        next: null,
      },
      arrears,
      lateFine,
      receipts: receipts.map((r) => this.rowOf(r)),
      concessions: given.map((g) => ({
        id: g.concessionId,
        name: g.concession.name,
        text: concessionText(g.concession, (h) => names.get(h)),
        note: g.note,
        grantedByName: g.grantedByName,
      })),
      heads: opted.map((o) => ({ headId: o.headId, name: o.head.name, amount: o.amount, note: o.note })),
      waivers: waivers.map((w) => ({
        id: w.id,
        instalment: w.instalment.name,
        amount: w.amount,
        reason: w.reason,
        byName: w.waivedByName,
        createdAt: w.createdAt.toISOString(),
      })),
      reminders: reminders.map((r) => ({
        id: r.id,
        kind: r.kind,
        amount: r.amount,
        sentTo: r.sentTo,
        byName: r.sentByName,
        createdAt: r.createdAt.toISOString(),
      })),
      followUps: followUps.map((f) => ({ id: f.id, note: f.note, promisedOn: isoDay(f.promisedOn), byName: f.byName, createdAt: f.createdAt.toISOString() })),
      guardians: guardians.map((g) => ({ name: g.user.name, relation: g.relation, phone: seesPhones ? g.user.phone : null, primary: g.primary })),
      credit,
      can: {
        collect: can(c.who, "fees.collect"),
        waive: can(c.who, "fees.waive"),
        manage: can(c.who, "fees.manage"),
        remind: can(c.who, "recovery.remind"),
        cancel: can(c.who, "fees.cancel"),
        refund: can(c.who, "fees.refund"),
      },
      options: {
        heads,
        concessions: concessions.map((x) => ({ id: x.id, name: x.name, text: concessionText(x, (h) => names.get(h)) })),
      },
    };
  }

  studentFees(c: SchoolCtx, id: string) {
    return this.run(c, (tx) => this.studentTx(tx, c, id));
  }

  /** The heads the office added for a student this year (transport), each at the plan's amount or their own. */
  setHeads(c: SchoolCtx, id: string, b: StudentHeadsBody) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, id);
      const session = await currentSession(tx, schoolId);
      const ids = b.heads.map((h) => h.headId);
      const heads = await tx.feeHead.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true, applies: true } });
      if (heads.length !== new Set(ids).size) throw Errors.notFound("Fee head");
      if (heads.some((h) => h.applies !== "opted")) throw Errors.validation("Only fees for students the office adds (like transport) can be added here.");
      const before = await tx.feeStudentHead.findMany({ where: { schoolId, studentId: st.id, sessionId: session.id }, select: { headId: true, amount: true } });
      await tx.feeStudentHead.deleteMany({ where: { schoolId, studentId: st.id, sessionId: session.id } });
      const name = await this.actor(c, tx);
      if (b.heads.length)
        await tx.feeStudentHead.createMany({
          data: b.heads.map((h) => ({
            schoolId,
            sessionId: session.id,
            studentId: st.id,
            headId: h.headId,
            amount: h.amount ?? null,
            note: h.note ?? null,
            addedByName: name,
          })),
        });
      const nameOf = new Map(heads.map((h) => [h.id, h.name]));
      await auditBy(tx, c, {
        action: "fees.student_heads",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        before: { heads: before.length },
        after: { heads: b.heads.map((h) => `${nameOf.get(h.headId)}${h.amount != null ? ` (${rupees(h.amount)})` : ""}`).join(", ") || "none" },
      });
      return this.studentTx(tx, c, st.id);
    });
  }

  /** The concessions a student has this year. Audited (who gave what, and why). */
  setConcessions(c: SchoolCtx, id: string, b: StudentConcessionsBody) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, id);
      const session = await currentSession(tx, schoolId);
      const want = [...new Set(b.concessionIds)];
      const found = await tx.feeConcession.findMany({ where: { schoolId, id: { in: want } }, select: { id: true, name: true, archivedAt: true } });
      if (found.length !== want.length) throw Errors.notFound("Concession");
      const had = await tx.feeStudentConcession.findMany({
        where: { schoolId, studentId: st.id, sessionId: session.id },
        select: { concessionId: true, concession: { select: { name: true } } },
      });
      const hadIds = new Set(had.map((h) => h.concessionId));
      const added = found.filter((f) => !hadIds.has(f.id));
      if (added.some((a) => a.archivedAt)) throw Errors.validation("That concession is archived. Restore it before giving it.");
      const removed = had.filter((h) => !want.includes(h.concessionId));
      if (!added.length && !removed.length) return this.studentTx(tx, c, st.id);
      const name = await this.actor(c, tx);
      if (removed.length)
        await tx.feeStudentConcession.deleteMany({
          where: { schoolId, studentId: st.id, sessionId: session.id, concessionId: { in: removed.map((r) => r.concessionId) } },
        });
      if (added.length)
        await tx.feeStudentConcession.createMany({
          data: added.map((a) => ({ schoolId, sessionId: session.id, studentId: st.id, concessionId: a.id, note: b.note ?? null, grantedByName: name })),
        });
      await auditBy(tx, c, {
        action: "fees.student_concessions",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        before: { concessions: had.map((h) => h.concession.name).join(", ") || "none" },
        after: { concessions: found.map((f) => f.name).join(", ") || "none", note: b.note ?? null },
      });
      return this.studentTx(tx, c, st.id);
    });
  }

  /** Let some or all of an instalment's late fine go, with the reason (audited). */
  waive(c: SchoolCtx, id: string, b: WaiveFineBody) {
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const st = await this.student(tx, schoolId, id);
      const session = await currentSession(tx, schoolId);
      const row = await studentDues(tx, schoolId, session, st.id, await schoolToday(tx, schoolId));
      const d = row?.dues.instalments.find((i) => i.id === b.instalmentId);
      if (!d) throw Errors.notFound("Instalment");
      if (d.fine.owed <= 0) throw Errors.validation(`There is no late fine on ${d.name} to let go.`);
      if (b.amount > d.fine.owed) throw Errors.validation(`The fine on ${d.name} is ${rupees(d.fine.owed)}.`);
      await tx.feeWaiver.create({
        data: { schoolId, studentId: st.id, instalmentId: d.id, amount: b.amount, reason: b.reason, waivedByName: await this.actor(c, tx) },
      });
      await auditBy(tx, c, {
        action: "fees.fine_waive",
        entity: "student",
        entityId: st.id,
        subject: st.name,
        after: { instalment: d.name, amount: b.amount, reason: b.reason },
      });
      return this.studentTx(tx, c, st.id);
    });
  }

  // -------------------------------------------------------------------------
  // Who owes what
  // -------------------------------------------------------------------------

  /** Dues of a class, a section or the school, with the last reminder, follow-up and parent for each. */
  async duesRows(tx: Tx, c: SchoolCtx, session: SessionRow, today: string, q: DuesFilterQuery): Promise<DuesRow[]> {
    const schoolId = c.who.schoolId;
    if (q.classId && !UUID.test(q.classId)) throw Errors.notFound("Class");
    const rows = await loadDues(tx, schoolId, session, { classId: q.classId, sectionId: q.sectionId }, today);
    const text = q.q?.trim().toLowerCase();
    const picked = rows.filter((r) => {
      if (r.student.status !== "active" && r.dues.totals.due <= 0) return false;
      if (text && !r.student.name.toLowerCase().includes(text) && !r.student.admissionNo.toLowerCase().includes(text)) return false;
      const s = statusOf(r);
      if (q.status === "overdue" && s !== "overdue") return false;
      if (q.status === "due" && !(s === "overdue" || s === "due")) return false;
      if (q.status === "paid" && s !== "paid") return false;
      if (q.minDays && daysOf(r) < q.minDays) return false;
      return true;
    });
    const ids = picked.map((r) => r.student.id);
    const [reminders, followUps, guardians] = ids.length
      ? await Promise.all([
          tx.feeReminder.groupBy({ by: ["studentId"], where: { schoolId, studentId: { in: ids } }, _max: { createdAt: true } }),
          tx.feeFollowUp.findMany({ where: { schoolId, studentId: { in: ids } }, orderBy: { createdAt: "desc" }, distinct: ["studentId"] }),
          tx.studentGuardian.findMany({
            where: { schoolId, studentId: { in: ids } },
            orderBy: [{ primary: "desc" }, { createdAt: "asc" }],
            distinct: ["studentId"],
            select: { studentId: true, user: { select: { name: true, phone: true } } },
          }),
        ])
      : [[], [], []];
    const lastReminder = new Map(reminders.map((r) => [r.studentId, r._max.createdAt]));
    const followUp = new Map(followUps.map((f) => [f.studentId, f]));
    const parent = new Map(guardians.map((g) => [g.studentId, g.user]));
    const phones = can(c.who, "guardians.view");
    return picked
      .map((r): DuesRow => {
        const f = followUp.get(r.student.id);
        const g = parent.get(r.student.id);
        const oldest = r.dues.instalments.find((i) => i.status === "overdue") ?? r.dues.instalments.find((i) => i.status === "due") ?? null;
        return {
          student: {
            id: r.student.id,
            name: r.student.name,
            admissionNo: r.student.admissionNo,
            rollNo: r.place.rollNo,
            section: r.place.section,
            classId: r.place.classId,
          },
          plan: r.dues.plan,
          payable: r.dues.totals.payable,
          paid: r.dues.totals.paid,
          due: r.dues.totals.due,
          overdue: r.dues.totals.overdue,
          fineOwed: r.dues.totals.fineOwed,
          oldestDue: oldest?.dueOn ?? null,
          daysOverdue: daysOf(r),
          status: statusOf(r),
          lastReminderAt: lastReminder.get(r.student.id)?.toISOString() ?? null,
          followUp: f ? { note: f.note, promisedOn: isoDay(f.promisedOn), at: f.createdAt.toISOString() } : null,
          guardian: g ? { name: g.name, phone: phones ? g.phone : null } : null,
        };
      })
      .sort(
        (a, b) =>
          b.overdue - a.overdue || b.due - a.due || a.student.section.localeCompare(b.student.section) || (a.student.rollNo ?? 1e9) - (b.student.rollNo ?? 1e9),
      );
  }

  dues(c: SchoolCtx, q: DuesFilterQuery): Promise<DuesList> {
    return this.run(c, async (tx) => {
      const session = await currentSession(tx, c.who.schoolId);
      const today = await schoolToday(tx, c.who.schoolId);
      const rows = await this.duesRows(tx, c, session, today, q);
      const classes = await tx.schoolClass.findMany({
        where: { schoolId: c.who.schoolId, sessionId: session.id },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { id: true, name: true, sections: { orderBy: { name: "asc" }, select: { id: true, name: true } } },
      });
      return {
        session: { id: session.id, name: session.name },
        today,
        rows,
        totals: {
          students: rows.length,
          due: rows.reduce((s, r) => s + r.due, 0),
          overdue: rows.reduce((s, r) => s + r.overdue, 0),
          defaulters: rows.filter((r) => r.status === "overdue").length,
        },
        classes: classes.map((k) => ({ id: k.id, name: k.name, sections: k.sections.map((s) => ({ id: s.id, label: sectionLabel(k.name, s.name) })) })),
        can: { remind: can(c.who, "recovery.remind"), collect: can(c.who, "fees.collect") },
      };
    });
  }

  async exportDues(c: SchoolCtx, q: DuesFilterQuery) {
    const { list, school } = await this.run(c, async (tx) => ({
      list: await this.dues(c, q),
      school: await tx.school.findUniqueOrThrow({ where: { id: c.who.schoolId }, select: { name: true, timezone: true } }),
    }));
    const columns: Column[] = [
      { header: "Class", width: 10 },
      { header: "Roll", width: 6, type: "number" },
      { header: "Admission no.", width: 14 },
      { header: "Student", width: 26 },
      { header: "Parent", width: 22 },
      { header: "Mobile", width: 15 },
      { header: "Year's fees (Rs)", width: 15, type: "number" },
      { header: "Paid (Rs)", width: 12, type: "number" },
      { header: "Due (Rs)", width: 12, type: "number" },
      { header: "Overdue (Rs)", width: 13, type: "number" },
      { header: "Late fine (Rs)", width: 13, type: "number" },
      { header: "Oldest due date", width: 14, type: "date" },
      { header: "Days overdue", width: 12, type: "number" },
      { header: "Last reminder", width: 16, type: "datetime" },
      { header: "Last follow-up", width: 36 },
      { header: "Promised to pay by", width: 16, type: "date" },
    ];
    const rows: Cell[][] = list.rows.map((r) => [
      r.student.section,
      r.student.rollNo,
      r.student.admissionNo,
      r.student.name,
      r.guardian?.name,
      r.guardian?.phone,
      r.payable,
      r.paid,
      r.due,
      r.overdue,
      r.fineOwed,
      r.oldestDue,
      r.daysOverdue || null,
      r.lastReminderAt,
      r.followUp?.note,
      r.followUp?.promisedOn,
    ]);
    const data = await listWorkbook({
      sheet: "Dues",
      columns,
      rows,
      school: school.name,
      timeZone: school.timezone,
      note: `Fees ${list.session.name} as on ${list.today}: ${list.totals.students} students, Rs ${list.totals.due} due, Rs ${list.totals.overdue} overdue.`,
    });
    return { data, fileName: `Fee dues ${list.today}.xlsx` };
  }

  // -------------------------------------------------------------------------
  // Families
  // -------------------------------------------------------------------------

  /** A child's fees (this year, a year they were here before, or a leaver's last year, read-only: a leaver pays at the office). */
  myFees(c: SchoolCtx, studentId?: string, year?: string): Promise<MyFees> {
    familyFees(c);
    return this.run(c, async (tx) => {
      const schoolId = c.who.schoolId;
      const { session, child: me, year: shown } = await familyYear(tx, c, studentId, year);
      const today = await schoolToday(tx, schoolId);
      const [row, receipts, settings, pending] = await Promise.all([
        studentDues(tx, schoolId, session, me.id, today),
        tx.feeReceipt.findMany({
          where: { schoolId, studentId: me.id },
          orderBy: { id: "desc" },
          take: 50,
          select: { id: true, number: true, amount: true, mode: true, paidOn: true, status: true, fileStatus: true },
        }),
        tx.feeSettings.findUnique({ where: { schoolId }, select: { gateway: true, gatewayKeyId: true, gatewaySecretEnc: true, lateFine: true } }),
        tx.feeOrder.findFirst({
          where: { schoolId, studentId: me.id, status: "created", expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
          select: { id: true, amount: true, createdAt: true },
        }),
      ]);
      const provider = liveProvider(settings) ?? "off";
      const fine = LateFineRule.safeParse(settings?.lateFine ?? {});
      return {
        student: { id: me.id, name: me.name, section: me.section?.label ?? null },
        leftOn: me.left?.on ?? null,
        session: { id: session.id, name: session.name },
        today,
        dues: row?.dues ?? {
          plan: "none",
          newAdmission: false,
          instalments: [],
          totals: { payable: 0, paid: 0, balance: 0, fineOwed: 0, overdue: 0, due: 0, advance: 0, concession: 0 },
          credit: NO_CREDIT,
          next: null,
        },
        receipts: receipts.map((r) => ({
          id: r.id,
          number: r.number,
          amount: r.amount,
          mode: r.mode,
          paidOn: isoDay(r.paidOn)!,
          status: r.status,
          ready: r.fileStatus === "ready",
        })),
        // paying in the app is for this year's fees, and not once the child has left
        online: { enabled: provider !== "off" && !me.left && shown.current, provider },
        pending: pending ? { id: pending.id, amount: pending.amount, createdAt: pending.createdAt.toISOString() } : null,
        lateFine: lateFineText(fine.success ? fine.data : NO_LATE_FINE),
      };
    });
  }
}

type DuesFilterQuery = z.output<typeof DuesQuery>;

export function statusOf(r: StudentDuesRow): DuesRow["status"] {
  if (r.dues.plan !== "published" || !r.dues.instalments.length) return r.dues.totals.due > 0 ? "due" : "none";
  if (r.dues.totals.overdue > 0) return "overdue";
  if (r.dues.totals.due > 0) return "due";
  return "paid";
}

export function daysOf(r: StudentDuesRow) {
  return Math.max(0, ...r.dues.instalments.filter((i) => i.status === "overdue").map((i) => i.daysOverdue));
}
