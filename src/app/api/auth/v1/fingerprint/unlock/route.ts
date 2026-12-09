import { z } from "zod";
import { api, body } from "@/server/http/api";
import { credentialJson, relyingParty, unlockWithFingerprint } from "@/server/core/identity/fingerprint";

/**
 * POST /api/auth/v1/fingerprint/unlock { refreshToken, surface, credential } — the WebAuthn
 * answer to /fingerprint/options; the answer is the same as a refresh. One that doesn't verify
 * is 401 FINGERPRINT_FAILED with `details.triesLeft`, counted with wrong PINs.
 */
export const POST = api({}, async ({ req, ip }) => {
  const input = await body(req, z.object({ refreshToken: z.string(), surface: z.enum(["teacher", "family"]), credential: credentialJson }));
  const s = await unlockWithFingerprint(input.refreshToken, input.surface, relyingParty(req.headers.get("origin")), input.credential, { ip });
  return { accessToken: s.accessToken, refreshToken: s.refreshToken, expiresIn: s.expiresIn };
});
