import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import "@/server/bootstrap";
import { AppError, Errors, toErrorBody } from "@/server/core/http/errors";
import { verifyAccessToken, type AccessClaims, type Surface } from "@/server/core/identity/tokens";
import { touchDevice } from "@/server/core/identity/lock";
import { versionHeaders } from "@/server/api/versions";

/**
 * Thin, versioned REST surface for native apps: /api/{surface}/v{n}/…
 * Conventions (doc "API design & versioning"): JSON camelCase, one error
 * shape, X-Client-Id / X-App-Version / Accept-Language on every call,
 * Deprecation/Sunset headers on old versions. What each operation takes and answers is
 * published as OpenAPI in /openapi, generated from src/server/api/contract.
 */
export type ApiContext = {
  req: NextRequest;
  claims: AccessClaims | null;
  clientId: string | null;
  appVersion: string | null;
  lang: string;
  params: Record<string, string>;
  ip: string | null;
};

type Options = {
  /** require a bearer token for this surface */
  surface?: Surface;
  /** family surface: a parent's business (requests, notices, the privacy notice), refused to a student's own login */
  parentsOnly?: boolean;
};

/** A student's own login reads; it never changes anything (doc: "Same app, read-only"). */
export const STUDENT_READ_ONLY = () => new AppError("STUDENT_READ_ONLY", "A student login can look at things but can't change anything.", 403);
export const PARENTS_ONLY = () => new AppError("PARENTS_ONLY", "This is for parents. Please use your parent's login.", 403);

export function api<T>(options: Options, handler: (ctx: ApiContext) => Promise<T>) {
  return async (req: NextRequest, route: { params: Promise<Record<string, string>> }) => {
    // X-API-Version, plus Deprecation and Sunset once the version is retiring (src/server/api/versions.ts)
    const headers = versionHeaders(req.nextUrl.pathname);
    try {
      let claims: AccessClaims | null = null;
      if (options.surface) {
        const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
        claims = await verifyAccessToken(token, options.surface);
        if (!claims) throw Errors.unauthenticated();
        if (claims.knd === "student") {
          if (options.parentsOnly) throw PARENTS_ONLY();
          if (req.method !== "GET" && req.method !== "HEAD") throw STUDENT_READ_ONLY();
        }
        // the app was used on this device (the app lock counts time away from here)
        if (claims.srf === "teacher" || claims.srf === "family") void touchDevice(claims.did).catch(() => {});
      }
      const data = await handler({
        req,
        claims,
        clientId: req.headers.get("x-client-id"),
        appVersion: req.headers.get("x-app-version"),
        lang: (req.headers.get("accept-language") ?? "en").slice(0, 2),
        params: (await route.params) ?? {},
        ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      });
      // a handler may answer with a file (a PDF report card) instead of JSON
      if (data instanceof Response) {
        for (const [k, v] of Object.entries(headers)) data.headers.set(k, v);
        return data;
      }
      return NextResponse.json(data ?? { ok: true }, { headers });
    } catch (err) {
      const { status, body } = toErrorBody(err);
      return NextResponse.json(body, { status, headers });
    }
  };
}

/** Parse and validate a JSON body; failures become VALIDATION_FAILED with field details. */
export async function body<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw Errors.validation("Request body must be JSON.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw Errors.validation("Some fields are missing or invalid.", parsed.error.flatten().fieldErrors);
  return parsed.data;
}

export function requireClientId(ctx: ApiContext) {
  if (!ctx.clientId) throw new AppError("CLIENT_ID_REQUIRED", "Send the X-Client-Id header.", 400);
  return ctx.clientId;
}

/**
 * Cursor pagination (doc: "Every list is paginated with cursor and limit"). A cursor is the
 * sort value and id of the last item on the page, opaque to the app: it sends `nextCursor`
 * back as `cursor` for the next page. Keyset paging, so new items never shift a page.
 * The database keeps microseconds and a JS date keeps milliseconds, so queries compare and
 * sort on the time truncated to milliseconds (with the id breaking ties).
 */
export type PageCursor = { at: string; id: string };

export function encodeCursor(at: Date | string, id: string) {
  return Buffer.from(JSON.stringify([at instanceof Date ? at.toISOString() : at, id])).toString("base64url");
}

export function decodeCursor(raw: string | null): PageCursor | null {
  if (!raw) return null;
  try {
    const [at, id] = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (typeof at === "string" && !Number.isNaN(Date.parse(at)) && typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)) return { at, id };
  } catch {
    /* fall through */
  }
  throw Errors.validation("That page cursor is not valid. Start again without it.");
}

/** `?cursor=…&limit=…` (limit 1–max, default 25). */
export function pageParams(req: NextRequest, max = 100, fallback = 25) {
  const asked = Number(req.nextUrl.searchParams.get("limit") ?? fallback);
  const limit = Math.min(max, Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : fallback));
  return { limit, after: decodeCursor(req.nextUrl.searchParams.get("cursor")) };
}

/** Rows fetched with `limit + 1`: the page, and the cursor for the next one (null at the end). */
export function toPage<T>(rows: T[], limit: number, key: (row: T) => [Date | string, string]) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit && items.length ? encodeCursor(...key(items[items.length - 1])) : null };
}
