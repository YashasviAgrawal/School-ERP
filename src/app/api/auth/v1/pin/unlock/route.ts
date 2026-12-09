import { z } from "zod";
import { api, body } from "@/server/http/api";
import { unlockWithPin } from "@/server/core/identity/pin";

/**
 * POST /api/auth/v1/pin/unlock { refreshToken, surface, pin } — after
 * /token/refresh answered 423 PIN_REQUIRED, the app shows its PIN pad and
 * sends the PIN here; the answer is the same as a refresh. A wrong PIN is
 * 401 PIN_WRONG with `details.triesLeft`; the fifth is 401 PIN_LOCKED_OUT and
 * the phone must sign in with an OTP again.
 */
export const POST = api({}, async ({ req, ip }) => {
  const input = await body(req, z.object({ refreshToken: z.string(), surface: z.enum(["teacher", "family"]), pin: z.string().max(8) }));
  const s = await unlockWithPin(input.refreshToken, input.surface, input.pin, { ip });
  return { accessToken: s.accessToken, refreshToken: s.refreshToken, expiresIn: s.expiresIn };
});
