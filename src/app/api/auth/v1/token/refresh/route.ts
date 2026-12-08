import { z } from "zod";
import { api, body } from "@/server/http/api";
import { refreshSession } from "@/server/core/identity/service";
import { Errors } from "@/server/core/http/errors";

/** POST /api/auth/v1/token/refresh — rotate the device's refresh token. */
export const POST = api({}, async (ctx) => {
  const input = await body(ctx.req, z.object({ refreshToken: z.string(), surface: z.enum(["teacher", "family", "admin", "platform"]) }));
  const s = await refreshSession(input.refreshToken, input.surface);
  if (!s) throw Errors.unauthenticated();
  return { accessToken: s.accessToken, refreshToken: s.refreshToken, expiresIn: s.expiresIn };
});
