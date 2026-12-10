import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { confirmOrder, orderStatus } from "@/server/modules/fees/online";
import { feesApi } from "@/server/modules/fees/family-api";
import { familyBodies } from "@/server/api/contract/family";
import { isUuid } from "@/lib/utils";

/**
 * POST /api/family/v1/students/{id}/fees/orders/{orderId}/confirm — hand back Razorpay's
 * answer; the signature is checked with the school's key secret and the receipt made once.
 */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  if (!isUuid(params.orderId)) throw Errors.notFound("Payment");
  const input = await body(req, familyBodies.confirmFeePayment);
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    const { today } = await feesApi(tx, schoolId, claims!.sub);
    const o = await orderStatus(tx, schoolId, params.orderId, claims!.sub);
    if (o.studentId !== params.id) throw Errors.notFound("Payment");
    return confirmOrder(tx, schoolId, params.orderId, input, "app", today);
  });
});
