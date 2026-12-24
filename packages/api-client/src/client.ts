import { ApiErrorBody, HealthResponse } from "@erp/contracts";
import type { z } from "zod";

/** An answer from the API that wasn't 2xx, in the API's one error shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The network failed before the API answered (offline, DNS, timeout). */
  get isNetwork() {
    return this.status === 0;
  }
}

export type ClientOptions = {
  /** "" on the web (same origin, /api/v2 is proxied); the API's address on mobile and on the server */
  baseUrl: string;
  /** the current access token, when the app keeps it (mobile); the web relies on the httpOnly cookie */
  getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /**
   * Called once when an answer is 401: get a new access token (rotating the
   * refresh token). Return false when the refresh failed and the person must
   * sign in again. Concurrent 401s share one refresh.
   */
  refresh?: () => Promise<boolean>;
  /** called after a failed refresh, e.g. to send the person to sign in */
  onSignedOut?: () => void;
  /** extra headers on every call (app version, platform, brand) */
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /**
   * Give each write an Idempotency-Key, and send the same key when the same
   * write is sent again after an answer that never came (no signal, a
   * timeout) or "still being saved": the server saves it once. After any
   * other answer the next write, even an identical one, is a new one.
   */
  idempotentWrites?: boolean;
  /**
   * Called after each answer from an API version being retired (it carries
   * Deprecation, and Sunset once its last day is set): the admin panel shows
   * its banner.
   */
  onRetiring?: (r: Retiring) => void;
};

/** A version being retired, from its answer's headers (RFC 9745 Deprecation, RFC 8594 Sunset): ISO times, null when not given. */
export type Retiring = { deprecatedAt: string | null; sunset: string | null };

const isoOf = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** Read an answer's Deprecation and Sunset; null when the version is current. */
export function retiringFrom(headers: { get(name: string): string | null }): Retiring | null {
  const deprecation = headers.get("deprecation");
  if (!deprecation) return null;
  const sunset = headers.get("sunset");
  // "@1806537600" (RFC 9745); an HTTP date or "true" from older drafts
  const at = /^@\d+$/.test(deprecation.trim()) ? isoOf(Number(deprecation.trim().slice(1)) * 1000) : isoOf(Date.parse(deprecation));
  return { deprecatedAt: at, sunset: sunset ? isoOf(Date.parse(sunset)) : null };
}

export type RequestOptions<T> = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** checks the answer at runtime; a mismatch is a bug, not the user's fault */
  schema?: z.ZodType<T>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** don't try a token refresh on 401 (the sign-in steps themselves) */
  skipRefresh?: boolean;
  /** this write's Idempotency-Key, when the caller keeps it (an outbox, across launches) */
  idempotencyKey?: string;
};

const PREFIX = "/api/v2";

/** Sign-in and session calls: tokens and cookies, never answered from a kept copy. */
const SESSION_CALL = /^\/(platform\/)?auth\//;
/** The server's answer to a write sent again while the first is still being saved. */
const STILL_SAVING = "REQUEST_IN_PROGRESS";

/** A new Idempotency-Key: 32 random hex digits. */
export function newIdempotencyKey() {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return "k-" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The sign-in steps: a 401 there means wrong details, not an expired token. */
const SIGN_IN_STEP = /^\/(platform\/)?auth\/(password|otp\/request|otp\/verify|student|select|refresh|sign-in|sign-out)$/;

export function createApiClient(opts: ClientOptions) {
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<boolean> | null = null;
  /** writes sent whose answer never came, by what was sent: their keys, for sending them again */
  const unanswered = new Map<string, string>();

  const refreshOnce = () => {
    if (!opts.refresh) return Promise.resolve(false);
    refreshing ??= opts.refresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  function url(path: string, query?: RequestOptions<unknown>["query"]) {
    const qs = query
      ? Object.entries(query)
          .filter(([, v]) => v !== undefined && v !== null && v !== "")
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join("&")
      : "";
    return `${opts.baseUrl.replace(/\/$/, "")}${PREFIX}${path.startsWith("/") ? path : `/${path}`}${qs ? `?${qs}` : ""}`;
  }

  const isFormBody = (body: unknown) => typeof FormData !== "undefined" && body instanceof FormData;
  const writeOf = (method: string, path: string, body: unknown, query?: RequestOptions<unknown>["query"]) =>
    `${method} ${url(path, query)} ${JSON.stringify(body ?? null)}`;

  /** The key an identical write sends now: the unanswered one's, else a new one (kept until the server answers). */
  function keyFor(method: string, path: string, body: unknown, query?: RequestOptions<unknown>["query"]) {
    const write = writeOf(method, path, body, query);
    let key = unanswered.get(write);
    if (!key) {
      key = newIdempotencyKey();
      unanswered.set(write, key);
      if (unanswered.size > 50) unanswered.delete(unanswered.keys().next().value!);
    }
    return key;
  }

  async function send(path: string, o: RequestOptions<unknown>) {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers, ...o.headers };
    const token = await opts.getAccessToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    const isForm = isFormBody(o.body);
    if (o.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
    const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
    try {
      return await doFetch(url(path, o.query), {
        method: o.method ?? (o.body === undefined ? "GET" : "POST"),
        headers,
        body: o.body === undefined ? undefined : isForm ? (o.body as FormData) : JSON.stringify(o.body),
        credentials: "include",
        signal,
      });
    } catch (e) {
      if (o.signal?.aborted) throw e;
      throw new ApiError(0, "NETWORK", "Can't reach the server. Check the internet connection and try again.");
    }
  }

  async function request<T = unknown>(path: string, given: RequestOptions<T> = {}): Promise<T> {
    const method = given.method ?? (given.body === undefined ? "GET" : "POST");
    // a write is saved once: an unanswered one sent again carries the same key
    const keyed = method !== "GET" && !SESSION_CALL.test(path) && !isFormBody(given.body) && (given.idempotencyKey || opts.idempotentWrites);
    const write = keyed ? writeOf(method, path, given.body, given.query) : null;
    const key = keyed ? (given.idempotencyKey ?? keyFor(method, path, given.body, given.query)) : null;
    const o = key ? { ...given, headers: { ...given.headers, "Idempotency-Key": key } } : given;
    const sentWith = await opts.getAccessToken?.();
    let res = await send(path, o);
    const signInStep = method === "POST" && SIGN_IN_STEP.test(path);
    if (res.status === 401 && opts.refresh && !o.skipRefresh && !signInStep) {
      // a renewal landed while this call was on its way: try the new token before renewing again (each renewal rotates the refresh token)
      const now = await opts.getAccessToken?.();
      if (now && now !== sentWith) res = await send(path, o);
    }
    if (res.status === 401 && opts.refresh && !o.skipRefresh && !signInStep) {
      if (await refreshOnce()) res = await send(path, o);
      else opts.onSignedOut?.();
    }
    const retiring = opts.onRetiring ? retiringFrom(res.headers) : null;
    if (retiring) opts.onRetiring!(retiring);
    const text = await res.text();
    const json: unknown = text ? safeJson(text) : undefined;
    const answer = res.ok ? null : ApiErrorBody.safeParse(json);
    // answered: the next write is a new one (unless the first is still being saved)
    if (write && unanswered.get(write) === key && !(answer?.success && answer.data.error.code === STILL_SAVING)) unanswered.delete(write);
    if (!res.ok) {
      const parsed = answer!;
      if (parsed.success) {
        const e = parsed.data.error;
        throw new ApiError(res.status, e.code, e.message, e.details, e.requestId ?? res.headers.get("x-request-id") ?? undefined);
      }
      throw new ApiError(res.status, "HTTP_" + res.status, "Something went wrong. Please try again.");
    }
    return o.schema ? o.schema.parse(json) : (json as T);
  }

  return {
    request,
    keyFor,
    get: <T>(path: string, o: Omit<RequestOptions<T>, "method" | "body"> = {}) => request<T>(path, { ...o, method: "GET" }),
    post: <T>(path: string, body?: unknown, o: Omit<RequestOptions<T>, "method" | "body"> = {}) =>
      request<T>(path, { ...o, method: "POST", body: body ?? {} }),
    patch: <T>(path: string, body: unknown, o: Omit<RequestOptions<T>, "method" | "body"> = {}) =>
      request<T>(path, { ...o, method: "PATCH", body }),
    put: <T>(path: string, body: unknown, o: Omit<RequestOptions<T>, "method" | "body"> = {}) =>
      request<T>(path, { ...o, method: "PUT", body }),
    delete: <T>(path: string, o: Omit<RequestOptions<T>, "method" | "body"> = {}) => request<T>(path, { ...o, method: "DELETE" }),
    health: (signal?: AbortSignal) => request("/health", { schema: HealthResponse, signal }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
