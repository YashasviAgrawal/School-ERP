import { z } from "zod";
import { api, body } from "@/server/http/api";
import { revokeRefreshToken } from "@/server/core/identity/tokens";

/** POST /api/auth/v1/logout — revoke this device's refresh token. */
export const POST = api({}, async (ctx) => {
  const input = await body(ctx.req, z.object({ refreshToken: z.string() }));
  await revokeRefreshToken(input.refreshToken);
  return { ok: true };
});
