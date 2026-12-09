import { and, eq } from "drizzle-orm";
import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { enrollments } from "@/server/core/academics/schema";
import { studentResults } from "@/server/modules/assessments/results";
import { resultsView } from "@/server/modules/assessments/view";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/**
 * GET /api/family/v1/students/{id}/results — coming-up tests and papers, date sheets,
 * published test marks with the class average, and exams whose results are out (each
 * with its report card link).
 */
export const GET = api({ surface: "family" }, async ({ claims, params }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("marks")) throw Errors.moduleDisabled("Marks");
    const session = await getCurrentSession(tx, schoolId);
    const [enr] = session
      ? await tx.select({ id: enrollments.id }).from(enrollments).where(and(eq(enrollments.sessionId, session.id), eq(enrollments.studentId, params.id)))
      : [];
    const r = session && enr ? await studentResults(tx, schoolId, params.id, session.id, todayISO()) : null;
    if (!r) return { section: null, upcoming: [], dateSheets: [], tests: [], exams: [] };
    return resultsView(r, params.id);
  });
});
