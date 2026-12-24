import { ApiError, createApiClient } from "@erp/api-client";
import { APP_HEADERS, type Me, type RefreshResult } from "@erp/contracts";
import { noteRetiring, noteRetiringFrom } from "./retiring";

/**
 * The browser's API client. Same origin: /api/v2 is proxied to the API (Next
 * rewrites in development, Nginx in production), so the httpOnly refresh
 * cookie is first-party. The 15-minute access token lives only in memory;
 * on a 401 the client renews it once with the cookie and retries.
 */
let accessToken: string | null = null;
const listeners = new Set<(me: Me | null) => void>();

export function onSession(fn: (me: Me | null) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function emit(me: Me | null) {
  for (const fn of listeners) fn(me);
}

/** Sent on every call: a web client (cookies), and which one (the design's X-Client-Id). */
const HEADERS = { "x-erp-client": "web", [APP_HEADERS.client]: "admin-web" };

/** A client without the refresh hook, for the refresh call itself. */
const bare = createApiClient({ baseUrl: "", headers: HEADERS, onRetiring: noteRetiring });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let renewing: Promise<Me | null> | null = null;

/**
 * Renew the access token with the cookie. Callers in this tab share one
 * request (the refresh token rotates, so a second one would race); another
 * tab renewing at the same moment gets "try again" and does.
 */
export function renew(): Promise<Me | null> {
  renewing ??= renewOnce().finally(() => {
    renewing = null;
  });
  return renewing;
}

async function renewOnce(): Promise<Me | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await bare.post<RefreshResult>("/auth/refresh", {});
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
  onRetiring: noteRetiring,
  getAccessToken: () => accessToken,
  refresh: async () => Boolean(await renew().catch(() => null)),
  onSignedOut: () => {
    accessToken = null;
    emit(null);
  },
});

/**
 * A signed-in fetch for answers that aren't JSON (an Excel file, say): the
 * same token and one renewal on 401 as the client. Errors come back as an
 * ApiError in the API's words.
 */
export async function fetchFile(path: string): Promise<{ blob: Blob; fileName: string | null }> {
  const go = () =>
    fetch(`/api/v2${path}`, { headers: { ...HEADERS, ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }, credentials: "include" }).catch(
      () => {
        throw new ApiError(0, "NETWORK", "Can't reach the server. Check the internet connection and try again.");
      },
    );
  let res = await go();
  if (res.status === 401 && (await renew().catch(() => null))) res = await go();
  noteRetiringFrom(res.headers);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    throw new ApiError(res.status, body?.error?.code ?? `HTTP_${res.status}`, body?.error?.message ?? "Something went wrong. Please try again.");
  }
  const cd = res.headers.get("content-disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1];
  const plain = /filename="?([^";]+)"?/i.exec(cd)?.[1];
  return { blob: await res.blob(), fileName: star ? decodeURIComponent(star) : (plain ?? null) };
}

/** A sentence for any error, for toasts and inline messages. */
export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}
