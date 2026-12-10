import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { audit } from "@/server/core/audit";
import { familyReceipt } from "@/server/modules/fees/family";
import { feesApi } from "@/server/modules/fees/family-api";
import { pdfResponse, receiptPdf } from "@/server/modules/fees/pdf";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/fees/receipts/{receiptId}/pdf — the receipt as a PDF. */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  if (!isUuid(params.receiptId)) throw Errors.notFound("Receipt");
  const pdf = await withStudentApi(claims!, params.id, async (tx, schoolId) => {
    const { timeZone, name } = await feesApi(tx, schoolId, claims!.sub);
    await familyReceipt(tx, schoolId, params.id, params.receiptId); // this child's, or not found
    const out = await receiptPdf(tx, schoolId, params.receiptId, timeZone);
    await audit(tx, { schoolId, actorId: claims!.sub, actorName: name, surface: "family", action: "fees.receipt_downloaded", entity: "fee_payment", entityId: params.receiptId, summary: `Downloaded receipt ${out.receipt.receiptNo} in the app` });
    return out;
  });
  return pdfResponse(pdf.bytes, pdf.filename);
});
