import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import "@/server/bootstrap";
import { AppError, Errors, toErrorBody } from "@/server/core/http/errors";
import { verifyAccessToken, type AccessClaims, type Surface } from "@/server/core/identity/tokens";

/**
 * Thin, versioned REST surface for native apps: /api/{surface}/v{n}/…
 * Conventions (doc "API design & versioning"): JSON camelCase, one error
 * shape, X-Client-Id / X-App-Version / Accept-Language on every call,
 * Deprecation/Sunset headers on old versions.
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
  version?: string;
  deprecation?: { sunset: string };
};

export function api<T>(options: Options, handler: (ctx: ApiContext) => Promise<T>) {
  return async (req: NextRequest, route: { params: Promise<Record<string, string>> }) => {
    const headers: Record<string, string> = { "X-API-Version": options.version ?? "v1" };
    if (options.deprecation) {
      headers["Deprecation"] = "true";
      headers["Sunset"] = new Date(options.deprecation.sunset).toUTCString();
    }
    try {
      let claims: AccessClaims | null = null;
      if (options.surface) {
        const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
        claims = await verifyAccessToken(token, options.surface);
        if (!claims) throw Errors.unauthenticated();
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

/** Cursor pagination helpers: every list takes `cursor` and `limit`. */
export function pageParams(req: NextRequest, max = 100) {
  const limit = Math.min(max, Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 25)));
  const cursor = req.nextUrl.searchParams.get("cursor");
  return { limit, cursor };
}
