import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { audit } from "@/server/core/audit";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { reportCardPdf, pdfResponse } from "@/server/modules/assessments/download";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/reportcards/{examId} — the report card PDF as of that exam. */
export const GET = api({ surface: "family" }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  if (!isUuid(params.examId)) throw Errors.notFound("Report card");
  const pdf = await withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("marks")) throw Errors.moduleDisabled("Marks");
    const out = await reportCardPdf(tx, schoolId, params.id, params.examId);
    await audit(tx, { schoolId, actorId: claims!.sub, actorName: null, surface: "family", action: "reportcards.downloaded", entity: "student", entityId: params.id, summary: `Downloaded ${out.filename} in the app` });
    return out;
  });
  return pdfResponse(pdf.bytes, pdf.filename);
});
