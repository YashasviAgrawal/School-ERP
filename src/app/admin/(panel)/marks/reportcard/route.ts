import { NextResponse, type NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { AppError } from "@/server/core/http/errors";
import { reportCardPdf, pdfResponse } from "@/server/modules/assessments/download";
import { isUuid } from "@/lib/utils";

const fail = (code: string, message: string, status: number) => NextResponse.json({ error: { code, message } }, { status });

/** A student's report card as of an exam, for the office or the class teacher. */
export async function GET(req: NextRequest) {
  const student = req.nextUrl.searchParams.get("student");
  const exam = req.nextUrl.searchParams.get("exam");
  if (!isUuid(student) || !isUuid(exam)) return fail("VALIDATION_FAILED", "Pick a student and an exam.", 400);
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("marks")) return fail("MODULE_NOT_ENABLED", "The Marks module is not enabled for this school.", 403);
  try {
    const pdf = await withAdmin(async (tx) => {
      const out = await reportCardPdf(tx, ctx.school.id, student, exam);
      if (!ctx.perms.has("marks.publish") && !ctx.perms.can("reportcards.view", { sectionId: out.sectionId })) return null;
      await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "reportcards.downloaded", entity: "student", entityId: student, summary: `Downloaded ${out.filename}` });
      return out;
    });
    if (!pdf) return fail("FORBIDDEN", "You don't have permission to see this report card.", 403);
    return pdfResponse(pdf.bytes, pdf.filename);
  } catch (e) {
    if (e instanceof AppError) return fail(e.code, e.message, e.status);
    throw e;
  }
}
