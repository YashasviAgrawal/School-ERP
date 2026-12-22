import { randomBytes } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { type OrderBody, type OrderView, type PayLine, allocate, amountFor, rupees, sectionLabel } from "@erp/contracts";
import { audit } from "@erp/db";
import { currentSession } from "../academics/academics.service";
import { signJwt, verifyJwt } from "../auth/jwt";
import { AppError, Errors } from "../common/errors";
import { type SchoolCtx, UUID } from "../common/school-ctx";
import { env } from "../config/env";
import { DB, type Db, REPORT_DB, type ReportDb, type Tx } from "../db/db.module";
import { processor } from "../jobs/processors";
import { myStudent } from "../timetable/family";
import { familyFees, schoolToday } from "./common";
import { studentDues } from "./dues";
import { FeesService } from "./fees.service";
import { type Provider, capturedPayment, checkoutValid, keysOf, openOrder, paymentsOff, testGatewayAllowed, webhookValid } from "./gateway";
import type { PayPageData } from "./pay-page";

export const RECONCILE_JOB = "fee-orders-reconcile";
/** how long a started payment stays open */
const ORDER_MINUTES = 30;

type OrderRow = {
  id: string;
  amount: number;
  status: "created" | "paid" | "failed" | "expired";
  provider: string;
  providerOrderId: string | null;
  receiptId: string | null;
  error: string | null;
  expiresAt: Date;
};

/** jsonb keeps its own key order, so lines are compared field by field */
const linesKey = (lines: PayLine[]) => lines.map((l) => `${l.instalmentId}:${l.headId ?? "fine"}:${l.amount}`).join(",");
const sameLines = (a: unknown, b: PayLine[]) => Array.isArray(a) && linesKey(a as PayLine[]) === linesKey(b);

/**
 * Paying fees in the app (Module 10): the parent picks instalments, the API
 * opens an order with the school's own gateway and hands back a payment page;
 * the money is confirmed by the checkout's signature, the gateway's webhook or,
 * failing both, the reconcile job asking the gateway. Each order makes at
 * most one receipt, however many of those arrive.
 */
@Injectable()
export class PaymentsService implements OnModuleInit {
  private readonly log = new Logger("Payments");

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
    private readonly fees: FeesService,
  ) {}

  onModuleInit() {
    processor("platform", RECONCILE_JOB, () => this.reconcile());
  }

  // -------------------------------------------------------------------------
  // The payment page link: a signed token naming the school and the order
  // -------------------------------------------------------------------------

  private token(schoolId: string, orderId: string, expiresAt: Date) {
    // the page stays readable for a while after the order closes, to show how it ended
    const ttl = Math.max(60, Math.ceil((expiresAt.getTime() - Date.now()) / 1000) + 2 * 3600);
    return signJwt({ typ: "pay", aud: "pay", sub: orderId, sch: schoolId }, env().JWT_SECRET, ttl).token;
  }

  /** The school and order a payment link is for, or null when it is forged or old. */
  openToken(token: string): { schoolId: string; orderId: string } | null {
    const c = verifyJwt(token, env().JWT_SECRET, { aud: "pay", typ: "pay" });
    if (!c || typeof c.sch !== "string" || !UUID.test(c.sch) || !UUID.test(c.sub)) return null;
    return { schoolId: c.sch, orderId: c.sub };
  }

  private payUrl(schoolId: string, o: { id: string; expiresAt: Date }) {
    return `${env().PUBLIC_API_URL.replace(/\/$/, "")}/api/v2/pay/${this.token(schoolId, o.id, o.expiresAt)}`;
  }

  private async view(tx: Tx, schoolId: string, o: OrderRow): Promise<OrderView> {
    const receipt = o.receiptId ? await tx.feeReceipt.findFirst({ where: { schoolId, id: o.receiptId }, select: { id: true, number: true } }) : null;
    const open = o.status === "created" && o.expiresAt > new Date() && Boolean(o.providerOrderId);
    return {
      id: o.id,
      amount: o.amount,
      status: o.status,
      provider: o.provider as Provider,
      payUrl: open ? this.payUrl(schoolId, o) : null,
      receipt,
      error: o.error,
      expiresAt: o.expiresAt.toISOString(),
    };
  }

  private readonly orderSelect = {
    id: true,
    amount: true,
    status: true,
    provider: true,
    providerOrderId: true,
    receiptId: true,
    error: true,
    expiresAt: true,
  } as const;

  // -------------------------------------------------------------------------
  // A parent starts a payment
  // -------------------------------------------------------------------------

  async start(c: SchoolCtx, b: OrderBody): Promise<OrderView> {
    familyFees(c);
    if (c.who.audience !== "parent") throw Errors.forbidden("pay fees here (a parent pays from their own sign-in)");
    const schoolId = c.who.schoolId;
    const made = await this.db.school(
      schoolId,
      async (tx) => {
        const session = await currentSession(tx, schoolId);
        const me = await myStudent(tx, c, session.id, b.studentId);
        const keys = await keysOf(tx, schoolId);
        if (!keys.provider) throw paymentsOff();
        const row = await studentDues(tx, schoolId, session, me.id, await schoolToday(tx, schoolId));
        if (!row || row.dues.plan !== "published") throw Errors.validation("There are no fees to pay yet.");
        const ids = [...new Set(b.instalmentIds)];
        const chosen = row.dues.instalments.filter((i) => ids.includes(i.id));
        if (chosen.length !== ids.length) throw Errors.notFound("Instalment");
        const amount = amountFor(row.dues, ids, new Set());
        if (amount <= 0) throw Errors.validation("The chosen instalments are already paid.");
        const { lines } = allocate(row.dues, ids, amount, new Set());

        // tapping Pay again picks up the payment started a moment ago
        const recent = await tx.feeOrder.findMany({
          where: {
            schoolId,
            studentId: me.id,
            userId: c.who.userId,
            status: "created",
            amount,
            provider: keys.provider,
            providerOrderId: { not: null },
            expiresAt: { gt: new Date(Date.now() + 5 * 60_000) },
          },
          orderBy: { createdAt: "desc" },
          take: 3,
          select: { ...this.orderSelect, lines: true },
        });
        const again = recent.find((o) => sameLines(o.lines, lines));
        if (again) return { reuse: await this.view(tx, schoolId, again) };

        const user = await tx.user.findUniqueOrThrow({ where: { id: c.who.userId }, select: { name: true } });
        const order = await tx.feeOrder.create({
          data: {
            schoolId,
            sessionId: session.id,
            studentId: me.id,
            userId: c.who.userId,
            userName: user.name,
            amount,
            lines,
            provider: keys.provider,
            expiresAt: new Date(Date.now() + ORDER_MINUTES * 60_000),
          },
          select: this.orderSelect,
        });
        return { order, keys, student: me.name };
      },
      { userId: c.who.userId },
    );
    if ("reuse" in made) return made.reuse!;

    // the gateway is called outside the transaction; a refusal closes the order
    let providerOrderId: string;
    try {
      providerOrderId = (
        await openOrder(made.keys, { amount: made.order.amount, receipt: made.order.id, notes: { student: made.student, order: made.order.id } })
      ).providerOrderId;
    } catch (e) {
      await this.db.school(schoolId, (tx) =>
        tx.feeOrder.update({ where: { id: made.order.id }, data: { status: "failed", error: e instanceof AppError ? e.message : "The gateway refused." } }),
      );
      throw e;
    }
    return this.db.school(schoolId, async (tx) => {
      const o = await tx.feeOrder.update({ where: { id: made.order.id }, data: { providerOrderId }, select: this.orderSelect });
      return this.view(tx, schoolId, o);
    });
  }

  /** A payment the family started: how it stands (asking the gateway when it is still open). */
  async order(c: SchoolCtx, id: string): Promise<OrderView> {
    familyFees(c);
    const schoolId = c.who.schoolId;
    if (!UUID.test(id)) throw Errors.notFound("Payment");
    const o = await this.db.school(
      schoolId,
      async (tx) => {
        const row = await tx.feeOrder.findFirst({
          where: { id, schoolId },
          select: { ...this.orderSelect, studentId: true, sessionId: true, createdAt: true },
        });
        if (!row) throw Errors.notFound("Payment");
        // only the child's own family (myStudent answers 404 for anyone else's), a leaver's too
        await myStudent(tx, c, row.sessionId, row.studentId, { leavers: true });
        return row;
      },
      { userId: c.who.userId },
    );
    if (o.status === "created" && o.provider === "razorpay" && o.providerOrderId && Date.now() - o.createdAt.getTime() > 15_000) {
      await this.check(schoolId, o.id, o.providerOrderId).catch((e: Error) => this.log.warn(`order ${o.id}: gateway check failed: ${e.message}`));
    }
    return this.db.school(schoolId, async (tx) =>
      this.view(tx, schoolId, await tx.feeOrder.findUniqueOrThrow({ where: { id: o.id }, select: this.orderSelect })),
    );
  }

  // -------------------------------------------------------------------------
  // The payment page
  // -------------------------------------------------------------------------

  async page(token: string, back: string | null): Promise<PayPageData | null> {
    const t = this.openToken(token);
    if (!t) return null;
    return this.db.school(t.schoolId, async (tx) => {
      const o = await tx.feeOrder.findFirst({
        where: { id: t.orderId, schoolId: t.schoolId },
        select: { ...this.orderSelect, lines: true, sessionId: true, userId: true, student: { select: { id: true, name: true } } },
      });
      if (!o) return null;
      const now = new Date();
      if (o.status === "created" && o.expiresAt <= now) {
        await tx.feeOrder.updateMany({ where: { id: o.id, status: "created" }, data: { status: "expired" } });
        o.status = "expired";
      }
      const [school, payer, enrolment, receipt, keys, instalments, heads] = await Promise.all([
        tx.school.findUniqueOrThrow({ where: { id: t.schoolId }, select: { name: true, brand: true } }),
        tx.user.findUnique({ where: { id: o.userId }, select: { name: true, phone: true } }),
        tx.enrolment.findFirst({
          where: { schoolId: t.schoolId, studentId: o.student.id, sessionId: o.sessionId },
          select: { section: { select: { name: true, class: { select: { name: true } } } } },
        }),
        o.receiptId ? tx.feeReceipt.findFirst({ where: { schoolId: t.schoolId, id: o.receiptId }, select: { number: true } }) : null,
        keysOf(tx, t.schoolId),
        tx.feeInstalment.findMany({ where: { schoolId: t.schoolId }, select: { id: true, name: true } }),
        tx.feeHead.findMany({ where: { schoolId: t.schoolId }, select: { id: true, name: true } }),
      ]);
      const brand = (school.brand ?? {}) as { color?: string; logoKey?: string };
      const inst = new Map(instalments.map((i) => [i.id, i.name]));
      const head = new Map(heads.map((h) => [h.id, h.name]));
      const base = `${env().PUBLIC_API_URL.replace(/\/$/, "")}/api/v2`;
      const self = `${base}/pay/${token}${back ? `?back=${encodeURIComponent(back)}` : ""}`;
      return {
        school: { name: school.name, color: brand.color ?? "#4338ca", logoUrl: brand.logoKey ? `${base}/public/schools/${t.schoolId}/logo` : null },
        student: { name: o.student.name, section: enrolment ? sectionLabel(enrolment.section.class.name, enrolment.section.name) : null },
        payer: { name: payer?.name ?? "", phone: payer?.phone ?? null },
        amount: o.amount,
        lines: (o.lines as PayLine[]).map((l) => ({
          instalment: inst.get(l.instalmentId) ?? "Fees",
          head: l.headId ? (head.get(l.headId) ?? "Fee") : "Late fine",
          amount: l.amount,
        })),
        provider: o.provider as Provider,
        status: o.status,
        error: o.error,
        receipt: receipt?.number ?? null,
        keyId: keys.keyId,
        providerOrderId: o.providerOrderId,
        self,
        confirm: `${base}/pay/${token}/razorpay`,
        test: `${base}/pay/${token}/test${back ? `?back=${encodeURIComponent(back)}` : ""}`,
        back,
      };
    });
  }

  /** The test gateway's two buttons. */
  async payTest(token: string, outcome: string) {
    const t = this.openToken(token);
    if (!t) throw linkExpired();
    const o = await this.db.school(t.schoolId, (tx) => tx.feeOrder.findFirst({ where: { id: t.orderId, schoolId: t.schoolId }, select: this.orderSelect }));
    if (!o || o.provider !== "test" || !testGatewayAllowed()) throw Errors.notFound("Payment");
    if (outcome === "fail") {
      await this.db.school(t.schoolId, (tx) =>
        tx.feeOrder.updateMany({
          where: { id: o.id, status: "created" },
          data: { status: "failed", error: "The test payment was declined. No money was taken." },
        }),
      );
      return;
    }
    if (o.status !== "created" || o.expiresAt <= new Date()) return;
    await this.complete(t.schoolId, o.id, `test_pay_${randomBytes(9).toString("base64url")}`);
  }

  /** Razorpay's checkout came back: check its signature, then record the payment. */
  async payRazorpay(token: string, b: { razorpay_order_id?: unknown; razorpay_payment_id?: unknown; razorpay_signature?: unknown }) {
    const t = this.openToken(token);
    if (!t) throw linkExpired();
    const [orderId, paymentId, signature] = [b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature].map((v) => (typeof v === "string" ? v : ""));
    const { o, keys } = await this.db.school(t.schoolId, async (tx) => ({
      o: await tx.feeOrder.findFirst({ where: { id: t.orderId, schoolId: t.schoolId }, select: this.orderSelect }),
      keys: await keysOf(tx, t.schoolId),
    }));
    if (!o || o.provider !== "razorpay") throw Errors.notFound("Payment");
    if (!paymentId || orderId !== o.providerOrderId || !checkoutValid(keys, "razorpay", orderId, paymentId, signature!))
      throw new AppError(
        "PAYMENT_UNCONFIRMED",
        "The payment couldn't be confirmed here. If money was taken, it will show in the app within a few minutes.",
        400,
      );
    const receipt = await this.complete(t.schoolId, o.id, paymentId);
    return { paid: true, receipt };
  }

  // -------------------------------------------------------------------------
  // The gateway tells us (webhook), or we ask it (reconcile)
  // -------------------------------------------------------------------------

  /** Razorpay's webhook for one school, signed with that school's webhook secret. */
  async webhook(schoolId: string, raw: Buffer | undefined, signature: string, body: unknown) {
    if (!UUID.test(schoolId) || !raw) throw badSignature();
    const exists = await this.db.platform((tx) => tx.school.findUnique({ where: { id: schoolId }, select: { id: true } }));
    if (!exists) throw badSignature();
    const keys = await this.db.school(schoolId, (tx) => keysOf(tx, schoolId));
    if (!webhookValid(keys, raw, signature)) throw badSignature();
    const e = body as { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; error_description?: string } } } };
    const p = e.payload?.payment?.entity;
    if (!p?.order_id) return { ok: true, handled: false };
    const o = await this.db.school(schoolId, (tx) =>
      tx.feeOrder.findFirst({ where: { schoolId, provider: "razorpay", providerOrderId: p.order_id }, select: { id: true, status: true } }),
    );
    if (!o) return { ok: true, handled: false };
    if ((e.event === "payment.captured" || e.event === "order.paid") && p.id) {
      await this.complete(schoolId, o.id, p.id, p.amount);
      return { ok: true, handled: true };
    }
    if (e.event === "payment.failed") {
      await this.db.school(schoolId, (tx) =>
        tx.feeOrder.updateMany({
          where: { id: o.id, status: "created" },
          data: { status: "failed", error: p.error_description ? `${p.error_description} No money was taken.` : "The payment did not go through." },
        }),
      );
      return { ok: true, handled: true };
    }
    return { ok: true, handled: false };
  }

  /** Ask Razorpay about one open order; record it when it was paid. */
  private async check(schoolId: string, orderId: string, providerOrderId: string) {
    const keys = await this.db.school(schoolId, (tx) => keysOf(tx, schoolId));
    const paid = await capturedPayment(keys, providerOrderId);
    if (paid) await this.complete(schoolId, orderId, paid.paymentId, paid.amountPaise);
    return Boolean(paid);
  }

  /**
   * Every few minutes: payments still open are checked with the gateway, and
   * those past their time with nothing paid are closed. Receipts still waiting
   * for their PDF a while after they were written (the job was lost, or the
   * demo seed wrote them) are queued again.
   */
  async reconcile() {
    const open = await this.report.query<{ school_id: string; id: string; provider: string; provider_order_id: string | null; expired: boolean }>(
      `select school_id, id, provider, provider_order_id, expires_at < now() as expired
         from fee_orders
        where status = 'created' and created_at > now() - interval '3 days'
        order by created_at limit 500`,
    );
    let paid = 0;
    let expired = 0;
    for (const o of open) {
      try {
        if (o.provider === "razorpay" && o.provider_order_id && (await this.check(o.school_id, o.id, o.provider_order_id))) {
          paid += 1;
          continue;
        }
        if (o.expired) {
          const n = await this.db.school(o.school_id, (tx) => tx.feeOrder.updateMany({ where: { id: o.id, status: "created" }, data: { status: "expired" } }));
          expired += n.count;
        }
      } catch (e) {
        this.log.warn(`school ${o.school_id}: order ${o.id} not reconciled: ${(e as Error).message}`);
      }
    }
    const waiting = await this.report.query<{ school_id: string; id: string }>(
      `select school_id, id from fee_receipts
        where file_status = 'queued' and created_at < now() - interval '2 minutes'
        order by created_at limit 200`,
    );
    for (const r of waiting) await this.fees.queuePdf(r.school_id, r.id);
    return { checked: open.length, paid, expired, receipts: waiting.length };
  }

  // -------------------------------------------------------------------------
  // Recording a payment: once per order
  // -------------------------------------------------------------------------

  /**
   * Mark the order paid and write its receipt, in one transaction. The order
   * is claimed with a conditional update, so a webhook and the checkout
   * arriving together make one receipt. A late payment on an expired or
   * failed order is still recorded: the money was taken.
   */
  async complete(schoolId: string, orderId: string, paymentId: string, amountPaise?: number) {
    const done = await this.db.school(schoolId, async (tx) => {
      const claimed = await tx.feeOrder.updateMany({
        where: { id: orderId, schoolId, receiptId: null, status: { in: ["created", "expired", "failed"] } },
        data: { status: "paid", providerPaymentId: paymentId, paidAt: new Date(), error: null },
      });
      const o = await tx.feeOrder.findUniqueOrThrow({ where: { id: orderId } });
      if (!claimed.count) return { receiptId: o.receiptId, notice: null };
      if (amountPaise != null && amountPaise !== o.amount * 100)
        this.log.warn(`school ${schoolId}: order ${o.id} was for ${o.amount * 100} paise but ${amountPaise} were paid`);
      const session = await tx.academicSession.findUniqueOrThrow({
        where: { id: o.sessionId },
        select: { id: true, name: true, startsOn: true, endsOn: true },
      });
      const r = await this.fees.record(tx, {
        schoolId,
        session,
        studentId: o.studentId,
        lines: o.lines as PayLine[],
        mode: "online",
        reference: paymentId,
        paidOn: await schoolToday(tx, schoolId),
        source: "online",
        note: null,
        by: { membershipId: null, name: o.userName },
        audit: (e) => audit(tx, schoolId, { ...e, actorId: o.userId, actorType: "user", ip: null, requestId: null }),
      });
      await tx.feeOrder.update({ where: { id: o.id }, data: { receiptId: r.receipt.id } });
      this.log.log(`school ${schoolId}: online payment ${rupees(o.amount)} recorded as ${r.receipt.number}`);
      return { receiptId: r.receipt.id, number: r.receipt.number, notice: r.notice };
    });
    if (done.notice && done.receiptId) await this.fees.afterReceipt(schoolId, done.receiptId, done.notice);
    return done.receiptId;
  }
}

const linkExpired = () => new AppError("LINK_EXPIRED", "This payment link has expired. Start again from Fees in the app.", HttpStatus.FORBIDDEN);
const badSignature = () => new AppError("SIGNATURE_INVALID", "The webhook signature doesn't match.", HttpStatus.BAD_REQUEST);
