import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { orderStatus } from "@/server/modules/fees/online";
import { feesApi } from "@/server/modules/fees/family-api";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/fees/orders/{orderId} — how a payment this parent started stands. */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  if (!isUuid(params.orderId)) throw Errors.notFound("Payment");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    await feesApi(tx, schoolId, claims!.sub);
    const o = await orderStatus(tx, schoolId, params.orderId, claims!.sub);
    if (o.studentId !== params.id) throw Errors.notFound("Payment");
    return { id: o.id, status: o.status, amount: o.amount, paymentId: o.paymentId, receiptNo: o.receiptNo, error: o.error };
  });
});
