import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { verifyAccessToken, type AccessClaims, type Surface } from "@/server/core/identity/tokens";
import type { IssuedSession } from "@/server/core/identity/service";
import { baseCookieOptions, cookieNames, DEVICE_COOKIE, loginPath } from "./cookies";

export async function setSessionCookies(surface: Surface, s: IssuedSession) {
  const jar = await cookies();
  const names = cookieNames(surface);
  jar.set(names.access, s.accessToken, { ...baseCookieOptions(), maxAge: s.expiresIn });
  jar.set(names.refresh, s.refreshToken, { ...baseCookieOptions(), expires: s.refreshExpiresAt });
  jar.set(DEVICE_COOKIE, s.deviceId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
}

export async function clearSessionCookies(surface: Surface) {
  const jar = await cookies();
  const names = cookieNames(surface);
  jar.delete(names.access);
  jar.delete(names.refresh);
}

export async function readRefreshCookie(surface: Surface) {
  return (await cookies()).get(cookieNames(surface).refresh)?.value;
}

export async function readDeviceCookie() {
  return (await cookies()).get(DEVICE_COOKIE)?.value ?? null;
}

/** Claims for the surface, or null. The proxy keeps the access token fresh. */
export const getClaims = cache(async (surface: Surface): Promise<AccessClaims | null> => {
  const token = (await cookies()).get(cookieNames(surface).access)?.value;
  return verifyAccessToken(token, surface);
});

export async function requireClaims(surface: Surface) {
  const claims = await getClaims(surface);
  if (!claims) redirect(loginPath(surface));
  return claims;
}

export async function requestMeta() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  const ua = h.get("user-agent");
  const label = ua ? describeUserAgent(ua) : null;
  return { ip, label, deviceId: await readDeviceCookie() };
}

function describeUserAgent(ua: string) {
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return `${browser}${os ? ` on ${os}` : ""}`;
}
