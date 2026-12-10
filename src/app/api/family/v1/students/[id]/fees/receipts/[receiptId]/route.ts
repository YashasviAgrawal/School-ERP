import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { familyReceipt } from "@/server/modules/fees/family";
import { feesApi } from "@/server/modules/fees/family-api";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/fees/receipts/{receiptId} — one of the child's receipts. */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  if (!isUuid(params.receiptId)) throw Errors.notFound("Receipt");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    await feesApi(tx, schoolId, claims!.sub);
    return familyReceipt(tx, schoolId, params.id, params.receiptId);
  });
});
