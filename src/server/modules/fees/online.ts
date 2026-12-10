import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { AppError, Errors } from "@/server/core/http/errors";
import { schools } from "@/server/core/platform/schema";
import { users } from "@/server/core/identity/schema";
import { students } from "@/server/core/people/schema";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { registerJob } from "@/server/jobs";
import { todayISO } from "@/lib/dates";
import { allocate, studentDues } from "./dues";
import { fineHeadId } from "./setup";
import { recordPayment } from "./collect";
import { feeAudit, rupees } from "./common";
import { gatewayCapturedPayment, gatewayCreateOrder, gatewayVerify, gatewayWebhookValid, getGateway, onlinePaymentOn, testSignature, type Provider } from "./gateway";
import { feeOrders, feePayments } from "./schema";

/** An unpaid order is kept a day: a payment confirmed later still lands. */
const ORDER_TTL_MS = 24 * 3600_000;
const MAX_OPEN_ORDERS_PER_HOUR = 10;

export type Parent = { schoolId: string; userId: string; name: string; ip?: string | null };

export type Checkout =
  | { provider: "test"; orderId: string; amount: number; url: string }
  | { provider: "razorpay"; orderId: string; amount: number; keyId: string; providerOrderId: string; currency: "INR"; name: string; description: string; prefill: { name: string; contact: string | null } };

/**
 * Parents pay whole instalments, oldest first (fines included). The lines are fixed when
 * the order is made, so the receipt shows exactly what was paid for.
 */
export async function createOrder(tx: Tx, p: Parent, studentId: string, sessionId: string, instalmentIds: string[], today: string): Promise<Checkout> {
  if (!(await onlinePaymentOn(tx, p.schoolId))) throw new AppError("ONLINE_PAYMENT_OFF", "This school doesn't take fees online yet. Please pay at the school office.", 409);
  const ids = [...new Set(instalmentIds)];
  if (!ids.length) throw Errors.validation("Pick what to pay.");
  const dues = await studentDues(tx, p.schoolId, studentId, sessionId, today);
  if (!dues || dues.structure !== "published") throw Errors.notFound("Fees");
  if (ids.some((id) => !dues.instalments.some((d) => d.id === id))) throw Errors.notFound("Instalment");
  const open = dues.instalments.filter((d) => d.status !== "paid");
  const pick = new Set(ids);
  if (ids.some((id) => !open.some((d) => d.id === id))) throw Errors.conflict("NOTHING_DUE", "That instalment is already paid. Pull down to refresh.");
  // oldest first: an instalment can't be paid while an earlier one is still open
  const last = Math.max(...open.map((d, n) => (pick.has(d.id) ? n : -1)));
  if (open.slice(0, last + 1).some((d) => !pick.has(d.id))) throw Errors.validation("Pay the earlier instalments first.");
  const amount = open.filter((d) => pick.has(d.id)).reduce((s, d) => s + d.balance + d.fine.owed, 0);
  if (amount <= 0) throw Errors.conflict("NOTHING_DUE", "Nothing is due for these instalments.");
  const { lines } = allocate(dues, ids, amount, await fineHeadId(tx, p.schoolId));

  const since = new Date(Date.now() - 3600_000);
  const recent = await tx
    .select()
    .from(feeOrders)
    .where(and(eq(feeOrders.schoolId, p.schoolId), eq(feeOrders.studentId, studentId), gte(feeOrders.createdAt, since)))
    .orderBy(desc(feeOrders.createdAt));
  // tapping Pay twice reuses the order already open for the same amount
  const shape = (ls: { instalmentId: string; headId: string; amount: number }[]) => ls.map((l) => `${l.instalmentId}:${l.headId}:${l.amount}`).join(",");
  const same = recent.find((o) => o.status === "created" && o.amount === amount && o.userId === p.userId && o.providerOrderId && shape(o.lines) === shape(lines));
  if (!same && recent.filter((o) => o.status === "created").length >= MAX_OPEN_ORDERS_PER_HOUR) throw Errors.rateLimited("Too many payment attempts. Please wait a while, or pay at the school office.");

  const [student] = await tx.select({ firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo }).from(students).where(eq(students.id, studentId));
  const [school] = await tx.select({ name: schools.name }).from(schools).where(eq(schools.id, p.schoolId));
  const [me] = await tx.select({ mobile: users.mobile }).from(users).where(eq(users.id, p.userId));
  let order = same ?? null;
  if (!order) {
    [order] = await tx
      .insert(feeOrders)
      .values({ schoolId: p.schoolId, sessionId, studentId, userId: p.userId, userName: p.name, amount, lines, provider: "test", expiresAt: new Date(Date.now() + ORDER_TTL_MS) })
      .returning();
    const g = await gatewayCreateOrder(tx, p.schoolId, { amount, receipt: order.id, notes: { student: student.admissionNo, order: order.id } });
    [order] = await tx.update(feeOrders).set({ provider: g.provider, providerOrderId: g.providerOrderId }).where(eq(feeOrders.id, order.id)).returning();
    await feeAudit(tx, p, "family", "fees.order_created", "fee_order", order.id, `Started an online payment of ${rupees(amount)} for ${student.firstName}`);
  }
  const description = `Fees for ${[student.firstName, student.lastName].filter(Boolean).join(" ")} (${student.admissionNo})`;
  if (order.provider === "test") return { provider: "test", orderId: order.id, amount, url: `/family/fees/checkout/${order.id}` };
  const keyId = (await getGateway(tx, p.schoolId))?.keyId ?? "";
  return { provider: "razorpay", orderId: order.id, amount, keyId, providerOrderId: order.providerOrderId!, currency: "INR", name: school?.name ?? "School fees", description, prefill: { name: p.name, contact: me?.mobile ?? null } };
}

export async function orderOf(tx: Tx, schoolId: string, orderId: string) {
  const [o] = await tx.select().from(feeOrders).where(and(eq(feeOrders.schoolId, schoolId), eq(feeOrders.id, orderId)));
  return o ?? null;
}

/**
 * The gateway says the order is paid: record the receipt once. Called by the app after
 * checkout (signature checked), by the webhook (body signature checked) and by the
 * reconcile job (asked the gateway). The second caller finds it already paid.
 */
export async function confirmOrder(tx: Tx, schoolId: string, orderId: string, proof: { providerPaymentId: string; signature?: string | null }, via: "app" | "webhook" | "reconcile", today: string) {
  const [o] = await tx.select().from(feeOrders).where(and(eq(feeOrders.schoolId, schoolId), eq(feeOrders.id, orderId))).for("update");
  if (!o) throw Errors.notFound("Payment");
  if (o.status === "paid" && o.paymentId) return { paymentId: o.paymentId, already: true };
  if (!o.providerOrderId) throw Errors.notFound("Payment");
  if (via === "app") {
    const ok = !!proof.signature && (await gatewayVerify(tx, schoolId, o.provider as Provider, o.providerOrderId, proof.providerPaymentId, proof.signature));
    // a forged or garbled answer: nothing is recorded; a real payment still arrives by webhook or reconcile
    if (!ok) throw new AppError("PAYMENT_NOT_VERIFIED", "We couldn't confirm this payment with the bank. If money left your account, the receipt shows in the app within a few minutes.", 422);
  }
  const pay = await recordPayment(tx, {
    schoolId,
    sessionId: o.sessionId,
    studentId: o.studentId,
    lines: o.lines,
    mode: "online",
    reference: proof.providerPaymentId,
    paidOn: today,
    source: "online",
    orderId: o.id,
    by: { userId: o.userId, name: o.userName },
  });
  await tx.update(feeOrders).set({ status: "paid", paymentId: pay.id, providerPaymentId: proof.providerPaymentId, paidAt: new Date(), error: null }).where(eq(feeOrders.id, o.id));
  return { paymentId: pay.id, already: false };
}

/** The parent closed the checkout or the bank declined: nothing was taken. */
export async function abandonOrder(tx: Tx, schoolId: string, orderId: string, userId: string, reason: string) {
  const o = await orderOf(tx, schoolId, orderId);
  if (!o || o.userId !== userId) throw Errors.notFound("Payment");
  if (o.status !== "created") return { status: o.status };
  await tx.update(feeOrders).set({ status: "failed", error: reason.slice(0, 200) }).where(eq(feeOrders.id, o.id));
  return { status: "failed" as const };
}

/** The built-in test gateway's "bank": pays (or declines) an order. Never available in production. */
export async function payTestOrder(tx: Tx, schoolId: string, orderId: string, userId: string, outcome: "success" | "failure", today: string) {
  const o = await orderOf(tx, schoolId, orderId);
  if (!o || o.userId !== userId || o.provider !== "test" || !o.providerOrderId) throw Errors.notFound("Payment");
  if (outcome === "failure") return { ...(await abandonOrder(tx, schoolId, orderId, userId, "Declined at the test gateway.")), paymentId: null };
  const providerPaymentId = `test_pay_${o.id.slice(0, 8)}${Date.now().toString(36)}`;
  const out = await confirmOrder(tx, schoolId, o.id, { providerPaymentId, signature: testSignature(o.providerOrderId, providerPaymentId) }, "app", today);
  return { status: "paid" as const, paymentId: out.paymentId };
}

/** Webhook: find our order from the gateway's order id. */
export async function orderByProviderId(tx: Tx, schoolId: string, provider: Provider, providerOrderId: string) {
  const [o] = await tx.select().from(feeOrders).where(and(eq(feeOrders.schoolId, schoolId), eq(feeOrders.provider, provider), eq(feeOrders.providerOrderId, providerOrderId)));
  return o ?? null;
}

/**
 * Every few minutes: ask the gateway about orders left open (the parent's phone lost signal
 * after paying), and close orders nobody paid within a day.
 */
export async function reconcileOrders(now = new Date(), onlySchoolIds?: string[]) {
  const list = await withSystem((tx) =>
    tx
      .selectDistinct({ schoolId: feeOrders.schoolId, timeZone: schools.timeZone })
      .from(feeOrders)
      .innerJoin(schools, eq(schools.id, feeOrders.schoolId))
      .where(and(eq(feeOrders.status, "created"), lt(feeOrders.createdAt, new Date(now.getTime() - 2 * 60_000)), onlySchoolIds ? inArray(feeOrders.schoolId, onlySchoolIds) : undefined)),
  );
  let confirmed = 0;
  let expired = 0;
  for (const s of list) {
    await withTenant({ schoolId: s.schoolId }, async (tx) => {
      if (!(await loadEnabledModules(tx, s.schoolId)).has("fees")) return;
      const open = await tx
        .select()
        .from(feeOrders)
        .where(and(eq(feeOrders.schoolId, s.schoolId), eq(feeOrders.status, "created"), lt(feeOrders.createdAt, new Date(now.getTime() - 2 * 60_000))))
        .limit(50);
      for (const o of open) {
        try {
          const paid = o.providerOrderId ? await gatewayCapturedPayment(tx, s.schoolId, o.provider as Provider, o.providerOrderId) : null;
          if (paid) {
            await confirmOrder(tx, s.schoolId, o.id, { providerPaymentId: paid.providerPaymentId }, "reconcile", todayISO(s.timeZone, now));
            confirmed++;
          } else if (o.expiresAt <= now) {
            await tx.update(feeOrders).set({ status: "expired" }).where(eq(feeOrders.id, o.id));
            expired++;
          }
        } catch (err) {
          console.error(`[fees] could not check order ${o.id}`, err);
        }
      }
    });
  }
  return { confirmed, expired };
}

/**
 * Razorpay tells the school's server about a payment (the parent may have closed the app
 * before it could confirm). The body is checked against the school's webhook secret.
 * Answers what the route should send: 400 for a bad signature, otherwise 200 (Razorpay
 * retries anything else, and an event we don't use needs no retry).
 */
export async function razorpayWebhook(schoolId: string, rawBody: string, signature: string | null): Promise<{ status: number; result: string }> {
  const [school] = await withSystem((tx) => tx.select({ id: schools.id, timeZone: schools.timeZone }).from(schools).where(eq(schools.id, schoolId)));
  if (!school) return { status: 404, result: "unknown school" };
  return withTenant({ schoolId }, async (tx) => {
    if (!signature || !(await gatewayWebhookValid(tx, schoolId, rawBody, signature))) return { status: 400, result: "bad signature" };
    let body: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string } }; order?: { entity?: { id?: string } } } };
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { status: 400, result: "not json" };
    }
    if (body.event !== "payment.captured" && body.event !== "order.paid") return { status: 200, result: "ignored" };
    const pay = body.payload?.payment?.entity;
    const providerOrderId = pay?.order_id ?? body.payload?.order?.entity?.id;
    if (!pay?.id || !providerOrderId || (pay.status && pay.status !== "captured")) return { status: 200, result: "ignored" };
    const o = await orderByProviderId(tx, schoolId, "razorpay", providerOrderId);
    if (!o) return { status: 200, result: "unknown order" };
    if (!(await loadEnabledModules(tx, schoolId)).has("fees")) return { status: 200, result: "fees off" };
    const out = await confirmOrder(tx, schoolId, o.id, { providerPaymentId: pay.id }, "webhook", todayISO(school.timeZone));
    return { status: 200, result: out.already ? "already recorded" : "recorded" };
  });
}

registerJob({ name: "fees.reconcile", everyMinutes: 5, run: (now) => reconcileOrders(now).then(() => undefined) });

/** The receipt an order became, if any (the app polls this after checkout). */
export async function orderStatus(tx: Tx, schoolId: string, orderId: string, userId: string) {
  const o = await orderOf(tx, schoolId, orderId);
  if (!o || o.userId !== userId) throw Errors.notFound("Payment");
  let receiptNo: string | null = null;
  if (o.paymentId) [{ receiptNo }] = await tx.select({ receiptNo: feePayments.receiptNo }).from(feePayments).where(eq(feePayments.id, o.paymentId));
  return { id: o.id, status: o.status, amount: o.amount, paymentId: o.paymentId, receiptNo, error: o.error, studentId: o.studentId };
}
