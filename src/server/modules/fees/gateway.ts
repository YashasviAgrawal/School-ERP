import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/server/db/client";
import { AppError, Errors } from "@/server/core/http/errors";
import { parseInput } from "@/server/core/http/validate";
import { openSecret, sealSecret, secretsReady } from "@/server/core/secrets";
import { feeAudit, need, type FeeActor } from "./common";
import { feeGateways } from "./schema";

/**
 * Online payment goes to the school's own gateway account (doc: "online payment and
 * receipts"). Razorpay is supported; a built-in test gateway (no real money) is offered
 * only where PAYMENTS_TEST_GATEWAY=on, for development and the automated tests.
 */

export type Provider = "razorpay" | "test";

export function testGatewayAllowed() {
  return process.env.PAYMENTS_TEST_GATEWAY === "on";
}

export type GatewayView = {
  provider: Provider;
  keyId: string | null;
  enabled: boolean;
  hasSecret: boolean;
  hasWebhookSecret: boolean;
  updatedAt: Date;
  updatedByName: string | null;
};

export async function getGateway(tx: Tx, schoolId: string): Promise<GatewayView | null> {
  const [g] = await tx.select().from(feeGateways).where(eq(feeGateways.schoolId, schoolId));
  if (!g) return null;
  return { provider: g.provider, keyId: g.keyId, enabled: g.enabled, hasSecret: !!g.keySecretEnc, hasWebhookSecret: !!g.webhookSecretEnc, updatedAt: g.updatedAt, updatedByName: g.updatedByName };
}

/** Parents can pay online when the school has a working gateway switched on. */
export async function onlinePaymentOn(tx: Tx, schoolId: string) {
  const g = await getGateway(tx, schoolId);
  if (!g?.enabled) return false;
  if (g.provider === "test") return testGatewayAllowed();
  return !!g.keyId && g.hasSecret;
}

const gatewayInput = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("razorpay"),
    keyId: z
      .string()
      .trim()
      .regex(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, "A Razorpay key ID looks like rzp_live_XXXXXXXX."),
    /** leave empty to keep the one already saved */
    keySecret: z.string().trim().max(100).nullish(),
    webhookSecret: z.string().trim().max(100).nullish(),
    enabled: z.boolean(),
  }),
  z.object({ provider: z.literal("test"), enabled: z.boolean() }),
]);
export type GatewayInput = z.input<typeof gatewayInput>;

export async function saveGateway(tx: Tx, a: FeeActor, raw: GatewayInput) {
  need(a, "fees.manage", "set up online payment");
  const input = parseInput(gatewayInput, raw);
  const [before] = await tx.select().from(feeGateways).where(eq(feeGateways.schoolId, a.schoolId));
  let row: Partial<typeof feeGateways.$inferInsert>;
  if (input.provider === "test") {
    if (!testGatewayAllowed()) throw Errors.validation("The test gateway is only available on development servers.");
    row = { provider: "test", keyId: null, keySecretEnc: null, webhookSecretEnc: null, enabled: input.enabled };
  } else {
    if (!secretsReady()) throw new AppError("SECRETS_NOT_SET", "This server can't store gateway secrets yet (SECRETS_KEY is missing). Ask VPS support.", 503);
    const sameAccount = before?.provider === "razorpay" && before.keyId === input.keyId;
    const secret = input.keySecret ? sealSecret(input.keySecret) : sameAccount ? before!.keySecretEnc : null;
    if (!secret) throw Errors.validation("Enter the key secret from your Razorpay dashboard.");
    const hook = input.webhookSecret ? sealSecret(input.webhookSecret) : sameAccount ? before!.webhookSecretEnc : null;
    row = { provider: "razorpay", keyId: input.keyId, keySecretEnc: secret, webhookSecretEnc: hook, enabled: input.enabled };
  }
  await tx
    .insert(feeGateways)
    .values({ schoolId: a.schoolId, provider: row.provider!, ...row, updatedBy: a.userId, updatedByName: a.name })
    .onConflictDoUpdate({ target: feeGateways.schoolId, set: { ...row, updatedBy: a.userId, updatedByName: a.name, updatedAt: new Date() } });
  await feeAudit(tx, a, "admin", "fees.gateway_saved", "school", a.schoolId, `${input.enabled ? "Turned on" : "Saved, switched off,"} online payment (${input.provider === "razorpay" ? `Razorpay ${input.keyId}` : "test gateway"})`, {
    before: before ? { provider: before.provider, keyId: before.keyId, enabled: before.enabled } : undefined,
    after: { provider: input.provider, keyId: input.provider === "razorpay" ? input.keyId : null, enabled: input.enabled },
  });
  return getGateway(tx, a.schoolId);
}

/* -------------------------------------------------------------- providers */

type Secrets = { keyId: string | null; keySecret: string | null; webhookSecret: string | null };

async function secretsOf(tx: Tx, schoolId: string): Promise<(Secrets & { provider: Provider; enabled: boolean }) | null> {
  const [g] = await tx.select().from(feeGateways).where(eq(feeGateways.schoolId, schoolId));
  if (!g) return null;
  return { provider: g.provider, enabled: g.enabled, keyId: g.keyId, keySecret: openSecret(g.keySecretEnc), webhookSecret: openSecret(g.webhookSecretEnc) };
}

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");
function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The test gateway signs like Razorpay does, with a server-only secret. */
function testSecret() {
  return createHash("sha256").update(`${process.env.AUTH_SECRET ?? ""}:test-gateway`).digest("hex");
}
export function testSignature(providerOrderId: string, providerPaymentId: string) {
  return hmac(testSecret(), `${providerOrderId}|${providerPaymentId}`);
}

function razorpayBase() {
  return (process.env.RAZORPAY_API_BASE || "https://api.razorpay.com").replace(/\/$/, "");
}

async function razorpay<T>(s: Secrets, path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  const res = await fetch(`${razorpayBase()}${path}`, {
    method: init.method,
    headers: { authorization: `Basic ${Buffer.from(`${s.keyId}:${s.keySecret}`).toString("base64")}`, "content-type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    redirect: "manual",
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = `Razorpay answered ${res.status}`;
    try {
      msg = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? msg;
    } catch {
      // keep the status
    }
    throw new AppError("GATEWAY_ERROR", `The payment gateway refused: ${msg}`, 502);
  }
  return JSON.parse(text) as T;
}

/** Open an order with the school's gateway. Amounts go in paise. */
export async function gatewayCreateOrder(tx: Tx, schoolId: string, o: { amount: number; receipt: string; notes: Record<string, string> }) {
  const s = await secretsOf(tx, schoolId);
  if (!s?.enabled) throw new AppError("ONLINE_PAYMENT_OFF", "This school doesn't take fees online yet. Please pay at the school office.", 409);
  if (s.provider === "test") {
    if (!testGatewayAllowed()) throw new AppError("ONLINE_PAYMENT_OFF", "This school doesn't take fees online yet. Please pay at the school office.", 409);
    return { provider: "test" as const, providerOrderId: `test_order_${randomBytes(9).toString("base64url")}`, keyId: null };
  }
  const out = await razorpay<{ id: string }>(s, "/v1/orders", { method: "POST", body: { amount: o.amount * 100, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes } });
  return { provider: "razorpay" as const, providerOrderId: out.id, keyId: s.keyId };
}

/** Razorpay's checkout hands back a signature over "order_id|payment_id" with the key secret. */
export async function gatewayVerify(tx: Tx, schoolId: string, provider: Provider, providerOrderId: string, providerPaymentId: string, signature: string) {
  if (provider === "test") return testGatewayAllowed() && same(testSignature(providerOrderId, providerPaymentId), signature);
  const s = await secretsOf(tx, schoolId);
  if (!s?.keySecret) return false;
  return same(hmac(s.keySecret, `${providerOrderId}|${providerPaymentId}`), signature);
}

/** A webhook is signed over its raw body with the webhook secret. */
export async function gatewayWebhookValid(tx: Tx, schoolId: string, rawBody: string, signature: string) {
  const s = await secretsOf(tx, schoolId);
  if (s?.provider !== "razorpay" || !s.webhookSecret) return false;
  return same(hmac(s.webhookSecret, rawBody), signature);
}

/** Ask the gateway whether an order was paid (for payments whose confirmation never reached us). */
export async function gatewayCapturedPayment(tx: Tx, schoolId: string, provider: Provider, providerOrderId: string) {
  if (provider !== "razorpay") return null;
  const s = await secretsOf(tx, schoolId);
  if (s?.provider !== "razorpay" || !s.keySecret) return null;
  const out = await razorpay<{ items: { id: string; status: string; amount: number }[] }>(s, `/v1/orders/${encodeURIComponent(providerOrderId)}/payments`, { method: "GET" });
  const paid = out.items.find((p) => p.status === "captured");
  return paid ? { providerPaymentId: paid.id, amountPaise: paid.amount } : null;
}
