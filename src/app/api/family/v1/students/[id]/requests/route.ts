import { api, body, pageParams, toPage } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { once } from "@/server/core/http/idempotency";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { familyActorFor, familyList, listTypes, raiseRequest } from "@/server/modules/requests/service";
import { getSchoolById } from "@/server/core/platform/schools";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";
import { familyBodies } from "@/server/api/contract/family";

/**
 * GET /api/family/v1/students/{id}/requests?cursor=&limit= — the child's requests, newest
 * first (25 a page), with `nextCursor`, and the types a parent can raise. This school year's
 * requests; `?session=` lists a past year's (read-only: raise new ones in this year).
 */
export const GET = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const { limit, after } = pageParams(req);
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("requests")) throw Errors.moduleDisabled("Requests");
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), todayISO());
    const [types, rows] = await Promise.all([listTypes(tx, schoolId, { activeOnly: true }), familyList(tx, schoolId, params.id, limit + 1, after, y?.sessionId)]);
    const page = toPage(rows, limit, (r) => [r.createdAt, r.id]);
    return {
      schoolYear: yearJson(y),
      types: y && !y.current ? [] : types.map((t) => ({ id: t.id, kind: t.kind, name: t.name, description: t.description })),
      requests: page.items,
      nextCursor: page.nextCursor,
    };
  });
});

/**
 * POST /api/family/v1/students/{id}/requests — raise a request for a child (doc: leave in
 * three taps). Body by kind: leave { typeId, fromDate, toDate, reason }; profile correction
 * { typeId, changes: [{ field, to }] }; certificate { typeId, certificate, purpose }; meeting
 * { typeId, topic, fromDate?, preferredTime? }; query { typeId, message }. Send an Idempotency-Key.
 */
export const POST = api({ surface: "family", parentsOnly: true }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const input = await body(req, familyBodies.raiseRequest);
  const key = req.headers.get("idempotency-key") ?? undefined;
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("requests")) throw Errors.moduleDisabled("Requests");
    const school = await getSchoolById(schoolId);
    const actor = await familyActorFor(tx, schoolId, claims!.sub, params.id);
    return once(tx, claims!.sub, "requests.raise", key, () => raiseRequest(tx, actor, input, null, todayISO(school?.timeZone)));
  });
});
