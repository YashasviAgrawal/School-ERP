import type { Surface } from "@/server/core/identity/tokens";

export const SURFACES: Surface[] = ["platform", "admin", "teacher", "family"];

export function cookieNames(surface: Surface) {
  return { access: `vps_${surface}_at`, refresh: `vps_${surface}_rt` } as const;
}

export const DEVICE_COOKIE = "vps_did";
export const FAMILY_CLIENT_COOKIE = "vps_family_client";
export const CHILD_COOKIE = "vps_child";
export const SESSION_PICK_COOKIE = "vps_session";
/** The parent app's past-year view: "<studentId>:<sessionId>", for this browsing session only (apps open in the current year). */
export const YEAR_COOKIE = "vps_year";

export const loginPath = (surface: Surface) => `/${surface}/login`;

export function baseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };
}
