import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { AppError } from "@/server/core/http/errors";
import { forbidden } from "@/server/core/excel";
import { pdfResponse, receiptPdf } from "@/server/modules/fees/pdf";
import { isUuid } from "@/lib/utils";

/** A receipt to print or hand over (A5 PDF). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return forbidden("The Fees module is not enabled for this school.");
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return forbidden("You don't have permission to see receipts.");
  if (!isUuid(id)) return Response.json({ error: { code: "NOT_FOUND", message: "Receipt not found." } }, { status: 404 });
  try {
    const pdf = await withAdmin(async (tx) => {
      const out = await receiptPdf(tx, ctx.school.id, id, ctx.school.timeZone);
      await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "fees.receipt_printed", entity: "fee_payment", entityId: id, summary: `Printed receipt ${out.receipt.receiptNo}` });
      return out;
    });
    return pdfResponse(pdf.bytes, pdf.filename);
  } catch (e) {
    if (e instanceof AppError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    throw e;
  }
}
