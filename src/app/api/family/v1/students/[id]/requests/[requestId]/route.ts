import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { requestDetail } from "@/server/modules/requests/service";
import { isUuid } from "@/lib/utils";

/** GET /api/family/v1/students/{id}/requests/{requestId} — one request with its thread. */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params }) => {
  if (!isUuid(params.id) || !isUuid(params.requestId)) throw Errors.notFound("Request");
  return withStudentApi(claims!, params.id, (tx, schoolId) => requestDetail(tx, schoolId, params.requestId, { kind: "family", studentId: params.id }));
});
