import { z } from "zod";
import { api, body } from "@/server/http/api";
import { fingerprintUnlockOptions, relyingParty } from "@/server/core/identity/fingerprint";

/**
 * POST /api/auth/v1/fingerprint/options { refreshToken, surface } — at the lock screen (after
 * /token/refresh answered 423 PIN_REQUIRED): WebAuthn request options naming this phone's
 * credential. 409 FINGERPRINT_NOT_SET when the phone only has a PIN.
 */
export const POST = api({}, async ({ req }) => {
  const input = await body(req, z.object({ refreshToken: z.string(), surface: z.enum(["teacher", "family"]) }));
  return fingerprintUnlockOptions(input.refreshToken, input.surface, relyingParty(req.headers.get("origin")));
});
