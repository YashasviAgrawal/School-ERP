/**
 * Lock 3 of the tech plan: every API route is listed here with how it keeps
 * schools apart. routes.test.ts fails when a route exists that isn't listed
 * (or a listed one is gone), so a new endpoint can't ship without a decision.
 *
 *   public       no sign-in and no school data (health)
 *   signed-link  the permission is a signed, expiring token for one file
 *   school       a signed-in school route: the cross-school suite signs in as
 *                School A and asks for School B's record, which must be 404
 *                (Module 3 onwards; `probe` says how)
 *   platform     console only (Module 4): a school is named in X-School-Id,
 *                checked and written to platform_access_log
 */
export type RouteRule =
  | { kind: "public"; why: string }
  | { kind: "signed-link"; why: string }
  | { kind: "school"; probe: { method: string; path: string; body?: unknown } }
  | { kind: "platform"; why: string };

export const ROUTES: Record<string, RouteRule> = {
  "GET /api/v2/health": { kind: "public", why: "Uptime check: dependency states only." },
  "PUT /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned upload: one key, one size, one type, 10 minutes." },
  "GET /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned download: one key, 5 minutes." },
};
