import { api } from "@/server/http/api";
import { pinCaller } from "@/server/core/identity/pin";
import { fingerprintSetupOptions, relyingParty } from "@/server/core/identity/fingerprint";

/**
 * POST /api/{teacher|family}/v1/me/fingerprint/options — WebAuthn creation options for this
 * phone's own fingerprint sensor (platform authenticator, user verification required). Pass them
 * to the platform's credential API, then PUT the answer to /me/fingerprint within two minutes.
 * 409 PIN_NOT_SET until the phone has a PIN: the PIN stays the way in when a finger doesn't read.
 */
export const POST = api({}, async ({ params, req }) => {
  const { claims } = await pinCaller(params.surface, req.headers.get("authorization"));
  return fingerprintSetupOptions(claims.sub, claims.did, relyingParty(req.headers.get("origin")));
});
