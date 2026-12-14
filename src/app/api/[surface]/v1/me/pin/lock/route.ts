import { api } from "@/server/http/api";
import { lockNow, pinCaller } from "@/server/core/identity/pin";

/** POST /api/{teacher|family}/v1/me/pin/lock — "Lock now": the next refresh asks for the PIN. */
export const POST = api({}, async ({ params, req }) => {
  const { claims } = await pinCaller(params.surface, req.headers.get("authorization"));
  return lockNow(claims.sub, claims.did);
});
