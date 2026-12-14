import { api, body } from "@/server/http/api";
import { pinCaller, pinStatus, removePin, setPin } from "@/server/core/identity/pin";
import { sharedBodies } from "@/server/api/contract/shared";

/**
 * GET /api/{teacher|family}/v1/me/pin — this phone's app lock: `set`, `setAt`,
 * `offer` (show the offer to set one after login), `fingerprint` (it also opens with the
 * phone's fingerprint; see /me/fingerprint) and `lockAfterMinutes`.
 */
export const GET = api({}, async ({ params, req }) => {
  const { claims } = await pinCaller(params.surface, req.headers.get("authorization"));
  return pinStatus(claims.sub, claims.did);
});

/** PUT /api/{teacher|family}/v1/me/pin { pin } — set or change this phone's PIN (4 digits; not 1111 or 1234). */
export const PUT = api({}, async ({ params, req, ip }) => {
  const { claims, surface } = await pinCaller(params.surface, req.headers.get("authorization"));
  const { pin } = await body(req, sharedBodies.setPin);
  return setPin(claims.sub, claims.did, pin, { surface, ip });
});

/** DELETE /api/{teacher|family}/v1/me/pin — turn the app lock off on this phone. */
export const DELETE = api({}, async ({ params, req, ip }) => {
  const { claims, surface } = await pinCaller(params.surface, req.headers.get("authorization"));
  return removePin(claims.sub, claims.did, { surface, ip });
});
