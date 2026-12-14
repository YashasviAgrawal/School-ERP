import { api } from "@/server/http/api";
import { pushCaller, testPush } from "@/server/core/notifications/push";

/** POST /api/{teacher|family}/v1/me/push/test — send a test alert to this phone now (5 in 15 minutes). */
export const POST = api({}, async ({ params, req }) => {
  const { claims } = await pushCaller(params.surface, req.headers.get("authorization"));
  return testPush(claims.sub, claims.did);
});
