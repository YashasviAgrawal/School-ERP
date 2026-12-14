import { api, body } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { decide } from "@/server/modules/requests/service";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";
import { teacherBodies } from "@/server/api/contract/teacher";

/**
 * POST /api/teacher/v1/requests/{id}/decision { decision: approve|reject|resolve, note } —
 * an approved leave writes "Leave" into attendance. Send an Idempotency-Key.
 */
export const POST = api({ surface: "teacher" }, async ({ claims, params, req, ip }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Request");
  const input = await body(req, teacherBodies.decide);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("requests")) throw Errors.moduleDisabled("Requests");
    const actor = { schoolId: ctx.schoolId, userId: ctx.userId, name: ctx.name, ip, perms: ctx.perms, surface: "teacher" as const };
    return once(tx, ctx.userId, "requests.decide", key, () => decide(tx, actor, params.id, input, todayISO(ctx.timeZone)));
  });
});
