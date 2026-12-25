import type { NextFunction, Request, Response } from "express";
import { type Env, env } from "../config/env";

/**
 * Retiring a version (the design's versioning rules): "A deprecated version
 * answers with Deprecation and Sunset headers; the admin panel shows a
 * banner." When v2's successor ships, set API_V2_DEPRECATED_AT (and
 * API_V2_SUNSET, at least a year later); every /api/v2 answer, errors
 * included, then carries
 *
 *   Deprecation: @1806537600              (RFC 9745: when it was deprecated)
 *   Sunset: Fri, 31 Mar 2028 00:00:00 GMT (RFC 8594: when it may stop answering)
 *
 * The shared client reads them (onRetiring) and the admin panel shows its banner.
 */

export type Retirement = { deprecatedAt: Date; sunset: Date | null };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export function v2Retirement(e: Pick<Env, "API_V2_DEPRECATED_AT" | "API_V2_SUNSET"> = env()): Retirement | null {
  if (!e.API_V2_DEPRECATED_AT) return null;
  return { deprecatedAt: day(e.API_V2_DEPRECATED_AT), sunset: e.API_V2_SUNSET ? day(e.API_V2_SUNSET) : null };
}

export function retirementHeaders(r: Retirement): Record<string, string> {
  return { Deprecation: `@${Math.floor(r.deprecatedAt.getTime() / 1000)}`, ...(r.sunset ? { Sunset: r.sunset.toUTCString() } : {}) };
}

/** The headers on every answer under /api/v2 while it is being retired; nothing while it is current. */
export function versionHeaders(retirement = v2Retirement()) {
  const headers = retirement ? retirementHeaders(retirement) : null;
  return (req: Request, res: Response, next: NextFunction) => {
    if (headers && req.originalUrl.startsWith("/api/v2")) res.set(headers);
    next();
  };
}

/** Answer headers a browser on another origin (the app's web build) may read. */
export const EXPOSED_HEADERS = ["Deprecation", "Sunset", "Idempotent-Replayed", "X-Request-Id"];
