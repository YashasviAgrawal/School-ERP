/**
 * Lock 3 of the tech plan: every API route is listed here with how it keeps
 * schools apart. routes.test.ts fails when a route exists that isn't listed
 * (or a listed one is gone), so a new endpoint can't ship without a decision.
 *
 *   public       no sign-in and no school data (health, the sign-in steps)
 *   signed-link  the permission is a signed, expiring token for one file
 *   self         the signed-in person's own things; the route takes no id,
 *                so the school can only be the one in the token
 *   school       a signed-in school route: the cross-school suite signs in as
 *                School A's admin and sends School B's ids ({role},
 *                {member}, {device}…, see cross-school.test.ts) in the path,
 *                query or body. By default the answer must be 404; with
 *                expect "no-leak" (lists) it must succeed without a single
 *                School B id in it
 *   platform     the console only; Module 4 adds X-School-Id, checked and
 *                written to platform_access_log
 */
export type RouteRule =
  | { kind: "public"; why: string }
  | { kind: "signed-link"; why: string }
  | { kind: "self"; why: string }
  | { kind: "school"; probe: Probe }
  | { kind: "platform"; why: string };

export type Probe = { method: string; path: string; body?: unknown; expect?: 404 | "no-leak" };

const signIn = (why: string): RouteRule => ({ kind: "public", why });

export const ROUTES: Record<string, RouteRule> = {
  "GET /api/v2/health": { kind: "public", why: "Uptime check: dependency states only." },
  "PUT /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned upload: one key, one size, one type, 10 minutes." },
  "GET /api/v2/files/local/:token": { kind: "signed-link", why: "Local stand-in for an S3 presigned download: one key, 5 minutes." },

  // signing in: before there is a school; each step proves who the person is
  "POST /api/v2/auth/password": signIn("Password sign-in; the school comes from the person's memberships, never the body (a school hint only narrows them)."),
  "POST /api/v2/auth/otp/request": signIn("Sends a code; the same answer for any number."),
  "POST /api/v2/auth/otp/verify": signIn("Code sign-in; memberships as for passwords."),
  "POST /api/v2/auth/student": signIn("Student sign-in; the admission number is looked up inside the named school only."),
  "POST /api/v2/auth/select": signIn("The picked membership must be one the signed selection token lists."),
  "POST /api/v2/auth/refresh": signIn("The refresh token names its school and is checked against that school's rows."),
  "POST /api/v2/auth/sign-out": signIn("Ends the family of the refresh token presented."),
  "POST /api/v2/platform/auth/sign-in": signIn("Console sign-in: password and authenticator code."),
  "POST /api/v2/platform/auth/refresh": signIn("Console refresh token (cookie)."),
  "POST /api/v2/platform/auth/sign-out": signIn("Ends the console sign-in of the cookie presented."),

  "GET /api/v2/auth/me": { kind: "self", why: "The person, school, role and permissions of the token." },
  "GET /api/v2/auth/memberships": { kind: "self", why: "The person's own memberships; crossing schools is the point, and only their own rows are visible (own_memberships policy)." },
  "POST /api/v2/auth/switch": { kind: "school", probe: { method: "POST", path: "/api/v2/auth/switch", body: { membershipId: "{member}", surface: "admin", client: "app" } } },
  "GET /api/v2/auth/devices": { kind: "self", why: "The person's devices in the token's school." },
  "POST /api/v2/auth/sign-out-everywhere": { kind: "self", why: "The person's devices in the token's school." },
  "PUT /api/v2/auth/password": { kind: "self", why: "The person's own password." },
  "DELETE /api/v2/auth/devices/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/auth/devices/{device}" } },

  "GET /api/v2/platform/auth/me": { kind: "platform", why: "The console user of the token." },

  // roles and team access
  "GET /api/v2/roles": { kind: "school", probe: { method: "GET", path: "/api/v2/roles", expect: "no-leak" } },
  "POST /api/v2/roles": { kind: "school", probe: { method: "POST", path: "/api/v2/roles", body: { name: "Copy of B", color: "#4f46e5", copyFrom: "{role}" } } },
  "GET /api/v2/roles/:id": { kind: "school", probe: { method: "GET", path: "/api/v2/roles/{role}" } },
  "PATCH /api/v2/roles/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/roles/{customRole}", body: { name: "Taken over" } } },
  "PUT /api/v2/roles/:id/permissions": { kind: "school", probe: { method: "PUT", path: "/api/v2/roles/{role}/permissions", body: { grants: {} } } },
  "DELETE /api/v2/roles/:id": { kind: "school", probe: { method: "DELETE", path: "/api/v2/roles/{customRole}" } },
  "GET /api/v2/team": { kind: "school", probe: { method: "GET", path: "/api/v2/team?roleId={role}", expect: "no-leak" } },
  "POST /api/v2/team": { kind: "school", probe: { method: "POST", path: "/api/v2/team", body: { name: "Intruder", phone: "9876500000", roleId: "{role}" } } },
  "PATCH /api/v2/team/:id": { kind: "school", probe: { method: "PATCH", path: "/api/v2/team/{member}", body: { status: "suspended" } } },
  "POST /api/v2/team/:id/sign-out": { kind: "school", probe: { method: "POST", path: "/api/v2/team/{member}/sign-out" } },
  "GET /api/v2/audit": { kind: "school", probe: { method: "GET", path: "/api/v2/audit?actorId={user}", expect: "no-leak" } },
};
