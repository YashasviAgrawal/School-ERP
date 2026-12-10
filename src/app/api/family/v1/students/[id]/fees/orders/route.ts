import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { createOrder } from "@/server/modules/fees/online";
import { feesApi } from "@/server/modules/fees/family-api";
import { familyBodies } from "@/server/api/contract/family";
import { isUuid } from "@/lib/utils";

/**
 * POST /api/family/v1/students/{id}/fees/orders — start paying whole instalments online,
 * oldest first. Answers what the app needs to open the school's own gateway. Parents only.
 */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const input = await body(req, familyBodies.startFeePayment);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    const { today, name } = await feesApi(tx, schoolId, claims!.sub);
    const sessionId = input.sessionId ?? (await getCurrentSession(tx, schoolId))?.id;
    if (!sessionId) throw Errors.notFound("School year");
    return once(tx, claims!.sub, "fees.order", key, () => createOrder(tx, { schoolId, userId: claims!.sub, name, ip }, params.id, sessionId, input.instalmentIds, today));
  });
});
