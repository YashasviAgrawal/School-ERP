import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpStatus } from "@nestjs/common";
import { decryptSecret } from "@erp/db";
import { AppError } from "../common/errors";
import { env } from "../config/env";
import type { Tx } from "../db/db.module";

/**
 * Online payment goes to the school's own gateway account, so the money
 * settles to the school (the tech plan's open decision). Razorpay is
 * supported with each school's keys; a built-in test gateway (no real
 * money) stands in for development and the tests, and is off in production
 * unless PAYMENTS_TEST_GATEWAY says otherwise.
 */

export type Provider = "test" | "razorpay";

export function testGatewayAllowed() {
  return env().PAYMENTS_TEST_GATEWAY ?? env().NODE_ENV !== "production";
}

/** The provider a school's families can pay with now, or null. */
export function liveProvider(s: { gateway: string; gatewayKeyId: string | null; gatewaySecretEnc: string | null } | null): Provider | null {
  if (s?.gateway === "test") return testGatewayAllowed() ? "test" : null;
  if (s?.gateway === "razorpay") return s.gatewayKeyId && s.gatewaySecretEnc ? "razorpay" : null;
  return null;
}

export const paymentsOff = () =>
  new AppError("ONLINE_PAYMENT_OFF", "This school doesn't take fees in the app yet. Please pay at the school office.", HttpStatus.CONFLICT);

type Keys = { provider: Provider | null; keyId: string | null; keySecret: string | null; webhookSecret: string | null };

export async function keysOf(tx: Tx, schoolId: string): Promise<Keys> {
  const s = await tx.feeSettings.findUnique({
    where: { schoolId },
    select: { gateway: true, gatewayKeyId: true, gatewaySecretEnc: true, gatewayWebhookEnc: true },
  });
  const open = (v: string | null | undefined) => (v ? decryptSecret(v, env().SECRETS_KEY) : null);
  return {
    provider: liveProvider(s),
    keyId: s?.gatewayKeyId ?? null,
    keySecret: open(s?.gatewaySecretEnc),
    webhookSecret: open(s?.gatewayWebhookEnc),
  };
}

const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");
function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The test gateway signs like Razorpay does, with a secret only this server knows. */
const testSecret = () => createHash("sha256").update(`${env().JWT_SECRET}:test-gateway`).digest("hex");
export const testSignature = (orderId: string, paymentId: string) => hmac(testSecret(), `${orderId}|${paymentId}`);

async function razorpay<T>(k: Keys, path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${env().RAZORPAY_API_BASE.replace(/\/$/, "")}${path}`, {
      method: init.method,
      headers: { authorization: `Basic ${Buffer.from(`${k.keyId}:${k.keySecret}`).toString("base64")}`, "content-type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
      redirect: "manual",
    });
  } catch {
    throw new AppError("GATEWAY_UNREACHABLE", "The payment gateway didn't answer. Please try again in a minute.", HttpStatus.BAD_GATEWAY);
  }
  const text = await res.text();
  if (!res.ok) {
    let why = `it answered ${res.status}`;
    try {
      why = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? why;
    } catch {
      // keep the status
    }
    throw new AppError("GATEWAY_ERROR", `The payment gateway refused: ${why}`, HttpStatus.BAD_GATEWAY);
  }
  return JSON.parse(text) as T;
}

/** Open an order with the school's gateway. Razorpay takes amounts in paise. */
export async function openOrder(k: Keys, o: { amount: number; receipt: string; notes: Record<string, string> }) {
  if (k.provider === "test") return { providerOrderId: `test_order_${randomBytes(9).toString("base64url")}` };
  if (k.provider !== "razorpay") throw paymentsOff();
  const out = await razorpay<{ id: string }>(k, "/v1/orders", {
    method: "POST",
    body: { amount: o.amount * 100, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes },
  });
  return { providerOrderId: out.id };
}

/** Razorpay's checkout hands back a signature over "order_id|payment_id" made with the key secret. */
export function checkoutValid(k: Keys, provider: Provider, orderId: string, paymentId: string, signature: string) {
  if (provider === "test") return testGatewayAllowed() && same(testSignature(orderId, paymentId), signature);
  return Boolean(k.keySecret) && same(hmac(k.keySecret!, `${orderId}|${paymentId}`), signature);
}

/** A Razorpay webhook is signed over its exact body with the webhook secret. */
export function webhookValid(k: Keys, rawBody: Buffer, signature: string) {
  if (!k.webhookSecret || !signature) return false;
  return same(createHmac("sha256", k.webhookSecret).update(rawBody).digest("hex"), signature);
}

/** Ask Razorpay whether an order was paid, for payments whose confirmation never reached us. */
export async function capturedPayment(k: Keys, providerOrderId: string) {
  if (k.provider !== "razorpay") return null;
  const out = await razorpay<{ items: { id: string; status: string; amount: number }[] }>(k, `/v1/orders/${encodeURIComponent(providerOrderId)}/payments`, {
    method: "GET",
  });
  const paid = out.items.find((p) => p.status === "captured");
  return paid ? { paymentId: paid.id, amountPaise: paid.amount } : null;
}
