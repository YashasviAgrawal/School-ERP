import { api, body } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { comment, familyActorFor, requestDetail } from "@/server/modules/requests/service";
import { isUuid } from "@/lib/utils";
import { familyBodies } from "@/server/api/contract/family";

/** POST /api/family/v1/students/{id}/requests/{requestId}/comments { body } — a parent's reply. */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id) || !isUuid(params.requestId)) throw Errors.notFound("Request");
  const input = await body(req, familyBodies.comment);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    await requestDetail(tx, schoolId, params.requestId, { kind: "family", studentId: params.id });
    const actor = await familyActorFor(tx, schoolId, claims!.sub, params.id);
    return once(tx, claims!.sub, "requests.comment", key, () => comment(tx, actor, "family", params.requestId, input.body));
  });
});
