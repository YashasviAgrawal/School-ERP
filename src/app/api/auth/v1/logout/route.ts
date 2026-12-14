import { api, body } from "@/server/http/api";
import { revokeRefreshToken } from "@/server/core/identity/tokens";
import { authBodies } from "@/server/api/contract/auth";

/** POST /api/auth/v1/logout — revoke this device's refresh token. */
export const POST = api({}, async (ctx) => {
  const input = await body(ctx.req, authBodies.logout);
  await revokeRefreshToken(input.refreshToken);
  return { ok: true };
});
