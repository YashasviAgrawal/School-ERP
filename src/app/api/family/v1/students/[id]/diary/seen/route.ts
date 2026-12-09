import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { enrollments } from "@/server/core/academics/schema";
import { markSeen } from "@/server/modules/diary/service";
import { isUuid } from "@/lib/utils";

/** POST /api/family/v1/students/{id}/diary/seen { entryIds } — the parent's "Seen" on diary entries. */
export const POST = api({ surface: "family" }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const input = await body(req, z.object({ entryIds: z.array(z.string().uuid()).min(1).max(50) }));
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("diary")) throw Errors.moduleDisabled("Diary");
    const session = await getCurrentSession(tx, schoolId);
    const [enr] = session
      ? await tx
          .select({ sectionId: enrollments.sectionId })
          .from(enrollments)
          .where(and(eq(enrollments.sessionId, session.id), eq(enrollments.studentId, params.id), eq(enrollments.status, "active")))
      : [];
    return markSeen(tx, schoolId, claims!.sub, { id: params.id, sectionId: enr?.sectionId ?? null }, input.entryIds);
  });
});
