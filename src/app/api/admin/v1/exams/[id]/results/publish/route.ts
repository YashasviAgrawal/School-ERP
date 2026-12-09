import { z } from "zod";
import { api, body } from "@/server/http/api";
import { withAdminApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { actorFrom } from "@/server/modules/assessments/common";
import { publishExamResults } from "@/server/modules/assessments/marks";
import { isUuid } from "@/lib/utils";

const publishBody = z.object({ sectionIds: z.array(z.string().uuid()).optional() });

/**
 * POST /api/admin/v1/exams/{id}/results/publish — publish an exam's results for every
 * ready section (or the ones named). A section is ready when all its papers are submitted
 * (and checked, if the school checks marks). Parents are notified. Send an Idempotency-Key.
 */
export const POST = api({ surface: "admin" }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Exam");
  const input = await body(req, publishBody);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withAdminApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
    const actor = actorFrom({ school: { id: ctx.schoolId, timeZone: ctx.timeZone }, user: { id: ctx.userId, name: ctx.name }, perms: ctx.perms }, "admin", ip);
    return once(tx, ctx.userId, "exams.results.publish", key, () => publishExamResults(tx, actor, params.id, input.sectionIds));
  });
});
