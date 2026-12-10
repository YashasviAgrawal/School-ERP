/**
 * Typed client for the VPS School ERP REST API (doc: "The typed api-client package is generated
 * from it"). The operation types and tables come from the OpenAPI specs in /openapi; this file is
 * the small runtime around them.
 *
 *   const family = createClient("family.v1", { baseUrl, clientId: "vps-family", appVersion: "1.4.0", token: () => store.accessToken });
 *   const { children } = await family.call("listChildren");
 *   const month = await family.call("getAttendance", { params: { studentId }, query: { month: "2027-07" } });
 */
import { surfaces, type Surfaces } from "./surfaces";

export type { Surfaces } from "./surfaces";
export type SurfaceVersion = keyof Surfaces;
export type OperationId<S extends SurfaceVersion> = keyof Surfaces[S] & string;
type Op<S extends SurfaceVersion, K extends OperationId<S>> = Surfaces[S][K] extends { params: infer P; query: infer Q; body: infer B; response: infer R } ? { params: P; query: Q; body: B; response: R } : never;
type IsEmpty<T> = keyof T extends never ? true : false;

/** What a call takes: only the parts the operation has (path params, query, body), plus an Idempotency-Key. */
export type Input<S extends SurfaceVersion, K extends OperationId<S>> = (IsEmpty<Op<S, K>["params"]> extends true ? { params?: undefined } : { params: Op<S, K>["params"] }) &
  (IsEmpty<Op<S, K>["query"]> extends true ? { query?: undefined } : { query?: Op<S, K>["query"] }) &
  (Op<S, K>["body"] extends undefined ? { body?: undefined } : { body: Op<S, K>["body"] }) & { idempotencyKey?: string; signal?: AbortSignal };

export type Output<S extends SurfaceVersion, K extends OperationId<S>> = Op<S, K>["response"];

/** The API's one error shape, thrown for every non-2xx answer. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ClientOptions = {
  /** e.g. https://erp.vps.in */
  baseUrl: string;
  /** X-Client-Id: the common app or a school's branded app */
  clientId: string;
  /** X-App-Version, compared with /config's minimum */
  appVersion?: string;
  /** Accept-Language: en or hi */
  language?: string | (() => string);
  /** the current access token (null when signed out) */
  token?: () => string | null | undefined | Promise<string | null | undefined>;
  /** for tests, or a platform without a global fetch */
  fetch?: typeof fetch;
  /** called with the Deprecation and Sunset headers when the server says this version is retiring */
  onDeprecated?: (info: { sunset: string | null }) => void;
};

const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export function createClient<S extends SurfaceVersion>(surface: S, options: ClientOptions) {
  const mod = surfaces[surface];
  const table = mod.operations as Record<string, { method: string; path: string; idempotent: boolean; file: boolean }>;
  const doFetch = options.fetch ?? fetch;
  let warned = false;

  async function call<K extends OperationId<S>>(id: K, ...rest: IsEmpty<Op<S, K>["params"]> extends true ? (Op<S, K>["body"] extends undefined ? [input?: Input<S, K>] : [input: Input<S, K>]) : [input: Input<S, K>]): Promise<Output<S, K>> {
    const input = (rest[0] ?? {}) as { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown; idempotencyKey?: string; signal?: AbortSignal };
    const o = table[id];
    if (!o) throw new Error(`Unknown operation ${String(id)} for ${surface}`);
    const path = o.path.replace(/\{([^}]+)\}/g, (_, name: string) => encodeURIComponent(String(input.params?.[name] ?? "")));
    const url = new URL(`${mod.basePath}${path}`, options.baseUrl);
    for (const [k, v] of Object.entries(input.query ?? {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { "X-Client-Id": options.clientId, Accept: o.file ? "*/*" : "application/json" };
    if (options.appVersion) headers["X-App-Version"] = options.appVersion;
    const lang = typeof options.language === "function" ? options.language() : options.language;
    if (lang) headers["Accept-Language"] = lang;
    const token = await options.token?.();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (input.body !== undefined) headers["Content-Type"] = "application/json";
    // a submit action carries a key, so a retry after a dropped connection never submits twice
    if (o.idempotent) headers["Idempotency-Key"] = input.idempotencyKey ?? newKey();
    const res = await doFetch(url, { method: o.method, headers, body: input.body === undefined ? undefined : JSON.stringify(input.body), signal: input.signal });
    if (res.headers.get("deprecation") && !warned) {
      warned = true;
      options.onDeprecated?.({ sunset: res.headers.get("sunset") });
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: unknown } } | null;
      throw new ApiError(res.status, err?.error?.code ?? "HTTP_ERROR", err?.error?.message ?? res.statusText, err?.error?.details);
    }
    return (o.file ? await res.blob() : await res.json()) as Output<S, K>;
  }

  return { surface, basePath: mod.basePath, call };
}
