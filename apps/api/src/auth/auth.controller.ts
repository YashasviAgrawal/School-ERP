import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import {
  ChangePassword,
  type ClientKind,
  type DeviceSession,
  type Me,
  type MembershipOption,
  MembershipsQuery,
  OtpRequest,
  type OtpSent,
  OtpSignIn,
  PasswordSignIn,
  PlatformChangePassword,
  PlatformSignIn,
  RefreshRequest,
  SelectMembership,
  ResendSignInCode,
  StudentSignIn,
  SwitchMembership,
  VerifySignInCode,
} from "@erp/contracts";
import { env } from "../config/env";
import { AppError } from "../common/errors";
import { ZodPipe } from "../common/zod.pipe";
import type { PlatformAccess, SchoolAccess } from "./access";
import { AuthService, type Meta } from "./auth.service";
import { Member, PlatformOnly, PlatformUser, Public, SignedIn, TemporaryPasswordOk } from "./decorators";
import type { Issued } from "./sessions";
import { TRUST_COOKIE } from "./sign-in-code";
import { appOf } from "../app-releases/app-releases.service";

/** The web keeps its refresh token here: httpOnly, first-party (same origin through the proxy). */
export const SCHOOL_COOKIE = "erp_rt";
export const PLATFORM_COOKIE = "erp_prt";
const SCHOOL_COOKIE_PATH = "/api/v2/auth";
const PLATFORM_COOKIE_PATH = "/api/v2/platform/auth";

/** Sign-in routes: 10 tries a minute from one address, on top of the per-account lock. */
const SIGN_IN_LIMIT = { default: { limit: 10, ttl: 60_000 } };

const secure = () => env().COOKIE_SECURE ?? env().NODE_ENV === "production";

function meta(req: Request, device?: string): Meta {
  return {
    ip: req.ip ?? null,
    device: device ?? deviceName(req.headers["user-agent"]),
    requestId: typeof (req as { id?: unknown }).id === "string" ? (req as { id: string }).id : null,
    trust: (req.cookies as Record<string, string> | undefined)?.[TRUST_COOKIE],
    app: appOf(req.headers),
  };
}

/** "Chrome on Windows", "Safari on iPhone"… from the User-Agent. */
export function deviceName(ua: string | undefined): string | null {
  if (!ua) return null;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? ua.slice(0, 60);
}

function setCookie(res: Response, name: string, path: string, issued: Issued) {
  res.cookie(name, issued.refreshToken, { httpOnly: true, sameSite: "lax", secure: secure(), path, expires: issued.refreshExpires });
}

function clearCookie(res: Response, name: string, path: string) {
  res.clearCookie(name, { httpOnly: true, sameSite: "lax", secure: secure(), path });
}

/**
 * The refresh token comes from the app's body, or from the web's cookie. A
 * cookie is only accepted with the X-ERP-Client header, which a page on
 * another site can't send without CORS allowing it.
 */
function refreshToken(req: Request, cookie: string, bodyToken?: string): { token?: string; client: ClientKind } {
  if (bodyToken) return { token: bodyToken, client: "app" };
  const fromCookie = (req.cookies as Record<string, string> | undefined)?.[cookie];
  if (fromCookie && req.headers["x-erp-client"] !== "web") throw new AppError("CLIENT_HEADER_MISSING", "This request needs the X-ERP-Client header.", 400);
  return { token: fromCookie, client: "web" };
}

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private send<T>(res: Response, out: { body: T; issued?: Issued; trust?: { token: string; expires: Date } }, client: ClientKind): T {
    if (out.issued && client === "web") setCookie(res, SCHOOL_COOKIE, SCHOOL_COOKIE_PATH, out.issued);
    if (out.trust && client === "web") res.cookie(TRUST_COOKIE, out.trust.token, { httpOnly: true, sameSite: "lax", secure: secure(), path: SCHOOL_COOKIE_PATH, expires: out.trust.expires });
    return out.body;
  }

  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("password")
  @HttpCode(200)
  async password(@Body(new ZodPipe(PasswordSignIn)) body: PasswordSignIn, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.send(res, await this.auth.password(body, meta(req, body.device)), body.client);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("otp/request")
  @HttpCode(200)
  requestOtp(@Body(new ZodPipe(OtpRequest)) body: { phone: string; surface: "admin" | "app" }, @Req() req: Request): Promise<OtpSent> {
    return this.auth.requestOtp(body, appOf(req.headers));
  }

  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("otp/verify")
  @HttpCode(200)
  async verifyOtp(
    @Body(new ZodPipe(OtpSignIn)) body: { phone: string; code: string; surface: "admin" | "app"; client: ClientKind; school?: string; device?: string; as?: "parent" | "staff" },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.send(res, await this.auth.verifyOtp(body, meta(req, body.device)), body.client);
  }

  /** The admin panel's second step: the code sent after the password. */
  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("code/verify")
  @HttpCode(200)
  async verifySignInCode(
    @Body(new ZodPipe(VerifySignInCode)) body: { stepToken: string; code: string; trust: boolean; client: ClientKind; device?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.send(res, await this.auth.verifySignInCode(body, meta(req, body.device)), body.client);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post("code/resend")
  @HttpCode(200)
  resendSignInCode(@Body(new ZodPipe(ResendSignInCode)) body: { stepToken: string }): Promise<OtpSent> {
    return this.auth.resendSignInCode(body);
  }

  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("student")
  @HttpCode(200)
  async student(
    @Body(new ZodPipe(StudentSignIn)) body: { school: string; admissionNo: string; password: string; client: ClientKind; device?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.send(res, await this.auth.student(body, meta(req, body.device)), body.client);
  }

  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("select")
  @HttpCode(200)
  async select(
    @Body(new ZodPipe(SelectMembership)) body: { selectionToken: string; membershipId: string; client: ClientKind; device?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.send(res, await this.auth.select(body, meta(req, body.device)), body.client);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("refresh")
  @HttpCode(200)
  async refresh(@Body(new ZodPipe(RefreshRequest)) body: { refreshToken?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, client } = refreshToken(req, SCHOOL_COOKIE, body.refreshToken);
    try {
      return this.send(res, await this.auth.refresh(token, client, meta(req)), client);
    } catch (e) {
      if (client === "web" && e instanceof AppError && e.code === "UNAUTHENTICATED") clearCookie(res, SCHOOL_COOKIE, SCHOOL_COOKIE_PATH);
      throw e;
    }
  }

  /** Sign out this device. Works with an expired access token, so it is public; the refresh token is the proof. */
  @Public()
  @Post("sign-out")
  @HttpCode(204)
  async signOut(@Body(new ZodPipe(RefreshRequest)) body: { refreshToken?: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = body.refreshToken ?? (req.cookies as Record<string, string> | undefined)?.[SCHOOL_COOKIE];
    await this.auth.signOutDevice(token);
    clearCookie(res, SCHOOL_COOKIE, SCHOOL_COOKIE_PATH);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Post("sign-out-everywhere")
  @HttpCode(204)
  async signOutEverywhere(@Member() who: SchoolAccess, @Res({ passthrough: true }) res: Response) {
    await this.auth.signOutEverywhere(who);
    clearCookie(res, SCHOOL_COOKIE, SCHOOL_COOKIE_PATH);
    clearCookie(res, TRUST_COOKIE, SCHOOL_COOKIE_PATH);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Get("me")
  me(@Member() who: SchoolAccess): Promise<Me> {
    return this.auth.me(who);
  }

  /** The person's schools and roles, to switch without signing in again. */
  @TemporaryPasswordOk()
  @SignedIn()
  @Get("memberships")
  memberships(@Member() who: SchoolAccess, @Query(new ZodPipe(MembershipsQuery)) q: { surface: "admin" | "app" }): Promise<MembershipOption[]> {
    return this.auth.memberships(who, q.surface);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Throttle(SIGN_IN_LIMIT)
  @Post("switch")
  @HttpCode(200)
  async switchTo(
    @Member() who: SchoolAccess,
    @Body(new ZodPipe(SwitchMembership)) body: { membershipId: string; surface: "admin" | "app"; client: ClientKind; device?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.send(res, await this.auth.switchTo(who, body, meta(req, body.device)), body.client);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Get("devices")
  devices(@Member() who: SchoolAccess): Promise<DeviceSession[]> {
    return this.auth.devices(who);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Delete("devices/:id")
  @HttpCode(204)
  async endDevice(@Member() who: SchoolAccess, @Param("id", new ParseUUIDPipe({ errorHttpStatusCode: 404 })) id: string) {
    await this.auth.endDevice(who, id);
  }

  @TemporaryPasswordOk()
  @SignedIn()
  @Throttle(SIGN_IN_LIMIT)
  @Put("password")
  @HttpCode(204)
  async changePassword(@Member() who: SchoolAccess, @Body(new ZodPipe(ChangePassword)) body: { current?: string; code?: string; next: string }, @Req() req: Request) {
    await this.auth.changePassword(who, body, meta(req));
  }

  /** A code by SMS to the person's own mobile, to set a new password without the forgotten one. */
  @TemporaryPasswordOk()
  @SignedIn()
  @Throttle(SIGN_IN_LIMIT)
  @Post("password/code")
  @HttpCode(200)
  requestPasswordCode(@Member() who: SchoolAccess): Promise<OtpSent> {
    return this.auth.requestPasswordCode(who);
  }
}

@Controller("platform/auth")
export class PlatformAuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(SIGN_IN_LIMIT)
  @Post("sign-in")
  @HttpCode(200)
  async signIn(@Body(new ZodPipe(PlatformSignIn)) body: { email: string; password: string; code: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const out = await this.auth.platformSignIn(body, meta(req));
    setCookie(res, PLATFORM_COOKIE, PLATFORM_COOKIE_PATH, out.issued);
    return out.body;
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post("refresh")
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token } = refreshToken(req, PLATFORM_COOKIE);
    try {
      const out = await this.auth.platformRefresh(token, meta(req));
      setCookie(res, PLATFORM_COOKIE, PLATFORM_COOKIE_PATH, out.issued);
      return out.body;
    } catch (e) {
      if (e instanceof AppError && e.code === "UNAUTHENTICATED") clearCookie(res, PLATFORM_COOKIE, PLATFORM_COOKIE_PATH);
      throw e;
    }
  }

  @Public()
  @Post("sign-out")
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.platformSignOut((req.cookies as Record<string, string> | undefined)?.[PLATFORM_COOKIE]);
    clearCookie(res, PLATFORM_COOKIE, PLATFORM_COOKIE_PATH);
  }

  @TemporaryPasswordOk()
  @PlatformOnly()
  @Get("me")
  me(@PlatformUser() who: PlatformAccess) {
    return this.auth.platformMe(who);
  }

  /** A console user's own password; other console sign-ins end. */
  @TemporaryPasswordOk()
  @PlatformOnly()
  @Throttle(SIGN_IN_LIMIT)
  @Put("password")
  @HttpCode(204)
  async changePassword(@PlatformUser() who: PlatformAccess, @Body(new ZodPipe(PlatformChangePassword)) body: { current: string; next: string }) {
    await this.auth.platformChangePassword(who, body, who.familyId ?? null);
  }
}
