import { NextResponse, type NextRequest } from "next/server";
import { getFamilyContext, withChild } from "@/server/context/family";
import { audit } from "@/server/core/audit";
import { AppError } from "@/server/core/http/errors";
import { schools } from "@/server/core/platform/schema";
import { familyReceipt } from "@/server/modules/fees/family";
import { pdfResponse, receiptPdf } from "@/server/modules/fees/pdf";
import { isUuid } from "@/lib/utils";
import { eq } from "drizzle-orm";

const fail = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });

/** One of the selected child's receipts as a PDF (parents only). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return fail("NOT_FOUND", "Receipt not found.", 404);
  const { child, user, student } = await getFamilyContext();
  if (student) return fail("FORBIDDEN", "Fees are for parents.", 403);
  if (!child.modules.includes("fees")) return fail("MODULE_NOT_ENABLED", "The Fees module is not enabled for this school.", 403);
  try {
    const pdf = await withChild(child.id, async (tx) => {
      await familyReceipt(tx, child.schoolId, child.id, id); // this child's, or not found
      const [s] = await tx.select({ tz: schools.timeZone }).from(schools).where(eq(schools.id, child.schoolId));
      const out = await receiptPdf(tx, child.schoolId, id, s?.tz ?? "Asia/Kolkata");
      await audit(tx, { schoolId: child.schoolId, actorId: user.id, actorName: user.name, surface: "family", action: "fees.receipt_downloaded", entity: "fee_payment", entityId: id, summary: `Downloaded receipt ${out.receipt.receiptNo}` });
      return out;
    });
    return pdfResponse(pdf.bytes, pdf.filename);
  } catch (e) {
    if (e instanceof AppError) return fail(e.code, e.message, e.status);
    throw e;
  }
}
