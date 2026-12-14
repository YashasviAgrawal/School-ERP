import { api } from "@/server/http/api";
import { verifyAccessToken } from "@/server/core/identity/tokens";
import { Errors } from "@/server/core/http/errors";
import { isTourApp, markTourSeen, tourStatus } from "@/server/core/onboarding/tour";

async function who(surface: string, auth: string | null) {
  if (!isTourApp(surface)) throw Errors.notFound("Tour");
  const claims = await verifyAccessToken(auth?.replace(/^Bearer\s+/i, ""), surface);
  if (!claims) throw Errors.unauthenticated();
  return { userId: claims.sub, app: surface };
}

/**
 * GET /api/{teacher|family}/v1/me/tour — { app, seen }. Apps show their
 * three-screen tour on first launch while `seen` is false (also in /config).
 */
export const GET = api({}, async ({ params, req }) => {
  const { userId, app } = await who(params.surface, req.headers.get("authorization"));
  return tourStatus(userId, app);
});

/** POST /api/{teacher|family}/v1/me/tour — the tour was finished or skipped. */
export const POST = api({}, async ({ params, req }) => {
  const { userId, app } = await who(params.surface, req.headers.get("authorization"));
  return markTourSeen(userId, app);
});
