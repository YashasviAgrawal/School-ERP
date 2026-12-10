import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { studentResults } from "@/server/modules/assessments/results";
import { resultsView } from "@/server/modules/assessments/view";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/**
 * GET /api/family/v1/students/{id}/results — coming-up tests and papers, date sheets,
 * published test marks with the class average, and exams whose results are out (each
 * with its report card link). `?session=` shows a past year, as it stood at its end.
 */
export const GET = api({ surface: "family" }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("marks")) throw Errors.moduleDisabled("Marks");
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), todayISO());
    const r = y?.sectionId ? await studentResults(tx, schoolId, params.id, y.sessionId, y.asOf) : null;
    if (!r) return { schoolYear: yearJson(y), section: null, upcoming: [], dateSheets: [], tests: [], exams: [] };
    return { schoolYear: yearJson(y), ...resultsView(r, params.id) };
  });
});
