import { api, body } from "@/server/http/api";
import { forgetPin } from "@/server/core/identity/pin";
import { authBodies } from "@/server/api/contract/auth";

/** POST /api/auth/v1/pin/forgot { refreshToken, surface } — "Forgot PIN?": signs this phone out and clears its PIN. */
export const POST = api({}, async ({ req, ip }) => {
  const input = await body(req, authBodies.pinForgot);
  await forgetPin(input.refreshToken, input.surface, { ip });
  return { ok: true };
});
