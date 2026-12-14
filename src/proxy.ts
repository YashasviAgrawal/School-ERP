import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken, type Surface } from "@/server/core/identity/tokens";
import { refreshSession, type IssuedSession } from "@/server/core/identity/service";
import { touchDevice } from "@/server/core/identity/lock";
import { AppError } from "@/server/core/http/errors";
import { baseCookieOptions, cookieNames, DEVICE_COOKIE } from "@/server/auth/cookies";

const PROTECTED: Surface[] = ["platform", "admin", "teacher", "family"];

const APP_LOCK: Surface[] = ["teacher", "family"];

/**
 * Keeps web sessions alive: if the 15-minute access token has expired, rotate
 * the refresh token and hand the fresh tokens to both the browser and this
 * request. Authorization itself is enforced again in every page and action.
 *
 * The app lock: each use of the teacher or parent app is noted on the device,
 * and a device with a PIN that was away too long is sent to the PIN pad
 * instead of being refreshed.
 */
export async function proxy(req: NextRequest) {
  const surface = req.nextUrl.pathname.split("/")[1] as Surface;
  if (!PROTECTED.includes(surface)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith(`/${surface}/login`) || req.nextUrl.pathname === `/${surface}/unlock`) return NextResponse.next();

  const names = cookieNames(surface);
  const access = req.cookies.get(names.access)?.value;
  const claims = access ? await verifyAccessToken(access, surface) : null;
  if (claims) {
    if (APP_LOCK.includes(surface)) void touchDevice(claims.did).catch(() => {});
    return NextResponse.next();
  }

  const refresh = req.cookies.get(names.refresh)?.value;
  const toLogin = () => {
    const url = req.nextUrl.clone();
    url.pathname = `/${surface}/login`;
    url.search = "";
    if (req.method === "GET" && req.nextUrl.pathname !== `/${surface}`) url.searchParams.set("next", req.nextUrl.pathname);
    // a school's own parent app (installed with start_url /family?school=CODE) opens on that school's login
    const school = req.nextUrl.searchParams.get("school");
    if (surface === "family" && school && /^[A-Za-z0-9-]{2,20}$/.test(school)) url.searchParams.set("school", school);
    const res = NextResponse.redirect(url);
    res.cookies.delete(names.access);
    res.cookies.delete(names.refresh);
    return res;
  };
  if (!refresh) return toLogin();

  let session: IssuedSession | null;
  try {
    session = await refreshSession(refresh, surface);
  } catch (err) {
    if (!(err instanceof AppError && err.code === "PIN_REQUIRED")) throw err;
    // locked: keep the refresh token for the PIN pad, and come back here after
    const url = req.nextUrl.clone();
    url.pathname = `/${surface}/unlock`;
    url.search = "";
    if (req.method === "GET" && req.nextUrl.pathname !== `/${surface}`) url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    const res = NextResponse.redirect(url);
    res.cookies.delete(names.access);
    return res;
  }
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
