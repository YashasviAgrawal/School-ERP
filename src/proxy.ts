import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken, type Surface } from "@/server/core/identity/tokens";
import { refreshSession } from "@/server/core/identity/service";
import { baseCookieOptions, cookieNames, DEVICE_COOKIE } from "@/server/auth/cookies";

const PROTECTED: Surface[] = ["platform", "admin", "teacher", "family"];

/**
 * Keeps web sessions alive: if the 15-minute access token has expired, rotate
 * the refresh token and hand the fresh tokens to both the browser and this
 * request. Authorization itself is enforced again in every page and action.
 */
export async function proxy(req: NextRequest) {
  const surface = req.nextUrl.pathname.split("/")[1] as Surface;
  if (!PROTECTED.includes(surface)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith(`/${surface}/login`)) return NextResponse.next();

  const names = cookieNames(surface);
  const access = req.cookies.get(names.access)?.value;
  if (access && (await verifyAccessToken(access, surface))) return NextResponse.next();

  const refresh = req.cookies.get(names.refresh)?.value;
  const toLogin = () => {
    const url = req.nextUrl.clone();
    url.pathname = `/${surface}/login`;
    url.search = "";
    if (req.method === "GET" && req.nextUrl.pathname !== `/${surface}`) url.searchParams.set("next", req.nextUrl.pathname);
    const res = NextResponse.redirect(url);
    res.cookies.delete(names.access);
    res.cookies.delete(names.refresh);
    return res;
  };
  if (!refresh) return toLogin();

  const session = await refreshSession(refresh, surface);
  if (!session) return toLogin();

  req.cookies.set(names.access, session.accessToken);
  req.cookies.set(names.refresh, session.refreshToken);
  const res = NextResponse.next({ request: { headers: req.headers } });
  res.cookies.set(names.access, session.accessToken, { ...baseCookieOptions(), maxAge: session.expiresIn });
  res.cookies.set(names.refresh, session.refreshToken, { ...baseCookieOptions(), expires: session.refreshExpiresAt });
  res.cookies.set(DEVICE_COOKIE, session.deviceId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
  return res;
}

export const config = {
  matcher: ["/platform/:path*", "/admin/:path*", "/teacher/:path*", "/family/:path*"],
};
