import type { NextRequest } from "next/server";
import { razorpayWebhook } from "@/server/modules/fees/online";
import { isUuid } from "@/lib/utils";

/**
 * Razorpay webhook for one school's own account (payment.captured, order.paid).
 * The school sets this URL and a secret in its Razorpay dashboard; see Fee setup.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ schoolId: string }> }) {
  const { schoolId } = await params;
  if (!isUuid(schoolId)) return Response.json({ error: { code: "NOT_FOUND", message: "Not found." } }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 256_000) return Response.json({ error: { code: "TOO_LARGE", message: "Body too large." } }, { status: 413 });
  try {
    const { status, result } = await razorpayWebhook(schoolId, raw, req.headers.get("x-razorpay-signature"));
    if (status !== 200) return Response.json({ error: { code: status === 400 ? "BAD_SIGNATURE" : "NOT_FOUND", message: result } }, { status });
    return Response.json({ ok: true, result });
  } catch (err) {
    console.error("[fees] webhook failed", err);
    // 500 makes Razorpay retry; reconcile picks it up too
    return Response.json({ error: { code: "INTERNAL", message: "Could not record the payment yet." } }, { status: 500 });
  }
}
