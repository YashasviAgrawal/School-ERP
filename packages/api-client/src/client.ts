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
};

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
};

const PREFIX = "/api/v2";

/** The sign-in steps: a 401 there means wrong details, not an expired token. */
const SIGN_IN_STEP = /^\/(platform\/)?auth\/(password|otp\/request|otp\/verify|student|select|refresh|sign-in|sign-out)$/;

export function createApiClient(opts: ClientOptions) {
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<boolean> | null = null;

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

  async function send(path: string, o: RequestOptions<unknown>) {
    const headers: Record<string, string> = { Accept: "application/json", ...opts.headers, ...o.headers };
    const token = await opts.getAccessToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    const isForm = typeof FormData !== "undefined" && o.body instanceof FormData;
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

  async function request<T = unknown>(path: string, o: RequestOptions<T> = {}): Promise<T> {
    const sentWith = await opts.getAccessToken?.();
    let res = await send(path, o);
    const method = o.method ?? (o.body === undefined ? "GET" : "POST");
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
    const text = await res.text();
    const json: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) {
      const parsed = ApiErrorBody.safeParse(json);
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
