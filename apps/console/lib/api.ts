import { ApiError, createApiClient } from "@erp/api-client";
import { APP_HEADERS, VISIT_REASON_HEADER, type PlatformMe, type PlatformSignInResult } from "@erp/contracts";

/**
 * The console's API client. Same origin: /api/v2 is proxied to the API (Next
 * rewrites in development, Nginx in production), so the console's httpOnly
 * refresh cookie (path /api/v2/platform/auth) is first-party. The 15-minute
 * access token lives only in memory; on a 401 the client renews it once and
 * retries.
 */
let accessToken: string | null = null;
const listeners = new Set<(me: PlatformMe | null) => void>();

export function onSession(fn: (me: PlatformMe | null) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function emit(me: PlatformMe | null) {
  for (const fn of listeners) fn(me);
}

/** Sent on every call: a web client (cookies), and which one (the design's X-Client-Id). */
const HEADERS = { "x-erp-client": "web", [APP_HEADERS.client]: "console-web" };

/** A client without the refresh hook, for the refresh call itself. */
const bare = createApiClient({ baseUrl: "", headers: HEADERS });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let renewing: Promise<PlatformMe | null> | null = null;

/** Renew the access token with the cookie; callers in this tab share one request (the refresh token rotates). */
export function renew(): Promise<PlatformMe | null> {
  renewing ??= renewOnce().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function renewOnce(): Promise<PlatformMe | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await bare.post<PlatformSignInResult>("/platform/auth/refresh", {});
      accessToken = r.tokens.accessToken;
      emit(r.me);
      return r.me;
    } catch (e) {
      if (e instanceof ApiError && e.code === "REFRESH_RACE") {
        await sleep(300 + attempt * 300);
        continue;
      }
      if (e instanceof ApiError && e.isNetwork) throw e;
      accessToken = null;
      return null;
    }
  }
  return null;
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export const api = createApiClient({
  baseUrl: "",
  headers: HEADERS,
  getAccessToken: () => accessToken,
  refresh: async () => Boolean(await renew().catch(() => null)),
  onSignedOut: () => {
    accessToken = null;
    emit(null);
  },
});

/** The header that says why a console user opens a school's data (the school sees it). */
export function reasonHeader(reason: string) {
  return { [VISIT_REASON_HEADER]: encodeURIComponent(reason) };
}

/** A sentence for any error, for toasts and inline messages. */
export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}

export const isApiError = (e: unknown, code?: string): e is ApiError => e instanceof ApiError && (!code || e.code === code);
