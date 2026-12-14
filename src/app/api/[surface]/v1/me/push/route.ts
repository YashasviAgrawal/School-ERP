import { api, body } from "@/server/http/api";
import { sharedBodies } from "@/server/api/contract/shared";
import { pushCaller, pushStatus, removePush, savePush } from "@/server/core/notifications/push";

/** GET /api/{teacher|family}/v1/me/push — whether this phone gets alerts, and the key to subscribe with. */
export const GET = api({}, async ({ params, req }) => {
  const { claims } = await pushCaller(params.surface, req.headers.get("authorization"));
  return pushStatus(claims.sub, claims.did);
});

/**
 * PUT /api/{teacher|family}/v1/me/push — turn alerts on for this phone: the installed app's web-push
 * subscription `{ kind: "web", endpoint, keys }`, or a native app's `{ kind: "fcm", token }`.
 */
export const PUT = api({}, async ({ params, req }) => {
  const { claims } = await pushCaller(params.surface, req.headers.get("authorization"));
  return savePush(claims.sub, claims.did, await body(req, sharedBodies.push));
});

/** DELETE /api/{teacher|family}/v1/me/push — turn alerts off for this phone (the inbox still gets everything). */
export const DELETE = api({}, async ({ params, req }) => {
  const { claims } = await pushCaller(params.surface, req.headers.get("authorization"));
  return removePush(claims.sub, claims.did);
});
