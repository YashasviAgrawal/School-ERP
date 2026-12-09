import { NextResponse, type NextRequest } from "next/server";
import { getFamilyContext, withChild } from "@/server/context/family";
import { audit } from "@/server/core/audit";
import { AppError } from "@/server/core/http/errors";
import { reportCardPdf, pdfResponse } from "@/server/modules/assessments/download";
import { isUuid } from "@/lib/utils";

const fail = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });

/** The selected child's report card as of an exam whose results are out. */
export async function GET(req: NextRequest) {
  const exam = req.nextUrl.searchParams.get("exam");
  if (!isUuid(exam)) return fail("VALIDATION_FAILED", "Pick an exam.", 400);
  const { child, user } = await getFamilyContext();
  if (!child.modules.includes("marks")) return fail("MODULE_NOT_ENABLED", "The Marks module is not enabled for this school.", 403);
  try {
    const pdf = await withChild(child.id, async (tx) => {
      const out = await reportCardPdf(tx, child.schoolId, child.id, exam);
      await audit(tx, { schoolId: child.schoolId, actorId: user.id, actorName: user.name, surface: "family", action: "reportcards.downloaded", entity: "student", entityId: child.id, summary: `Downloaded ${out.filename}` });
      return out;
    });
    return pdfResponse(pdf.bytes, pdf.filename);
  } catch (e) {
    if (e instanceof AppError) return fail(e.code, e.message, e.status);
    throw e;
  }
}
