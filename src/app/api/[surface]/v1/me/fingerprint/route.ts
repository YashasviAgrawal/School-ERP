import { api, body } from "@/server/http/api";
import { pinCaller } from "@/server/core/identity/pin";
import { credentialJson, fingerprintOff, fingerprintSetup, relyingParty } from "@/server/core/identity/fingerprint";

/**
 * PUT /api/{teacher|family}/v1/me/fingerprint { id, rawId, type, response, ... } — the WebAuthn
 * answer to /me/fingerprint/options. Turns fingerprint unlock on for this phone and answers with
 * the app lock (as GET /me/pin). 400 FINGERPRINT_FAILED if it doesn't verify.
 */
export const PUT = api({}, async ({ params, req, ip }) => {
  const { claims, surface } = await pinCaller(params.surface, req.headers.get("authorization"));
  const answer = await body(req, credentialJson);
  return fingerprintSetup(claims.sub, claims.did, relyingParty(req.headers.get("origin")), answer, { surface, ip });
});

/** DELETE /api/{teacher|family}/v1/me/fingerprint — turn fingerprint unlock off; the PIN stays. */
export const DELETE = api({}, async ({ params, req, ip }) => {
  const { claims, surface } = await pinCaller(params.surface, req.headers.get("authorization"));
  return fingerprintOff(claims.sub, claims.did, { surface, ip });
});
