import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { familyFees } from "@/server/modules/fees/family";
import { feesApi } from "@/server/modules/fees/family-api";
import { isUuid } from "@/lib/utils";

/**
 * GET /api/family/v1/students/{id}/fees — what is due this year (once the school publishes the
 * class's fees), earlier years still owing, receipts, and whether this parent can pay online.
 * `?session=` shows a past year. Parents only.
 */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    const { today } = await feesApi(tx, schoolId, claims!.sub);
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), today);
    if (!y) return { schoolYear: null, published: false, dues: null, arrears: [], receipts: [], online: false, canPay: false, pending: null };
    const f = await familyFees(tx, schoolId, params.id, y.sessionId, y.asOf, { canPay: y.current, current: y.current });
    return { schoolYear: yearJson(y), ...f };
  });
});
