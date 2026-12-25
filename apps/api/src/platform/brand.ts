import { env } from "../config/env";

/**
 * What schools.brand holds: { color, appName, logoKey, logoVersion }. The logo
 * is a file in the school's own folder (schools/<id>/school-logo/…); people
 * see it through the public logo link below, never by its key.
 */
export type Brand = { color?: string; appName?: string; logoKey?: string; logoVersion?: string };

export function readBrand(json: unknown): Brand {
  const b = (json ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { color: str(b.color), appName: str(b.appName), logoKey: str(b.logoKey), logoVersion: str(b.logoVersion) };
}

/** The school's logo for sign-in screens, emails and the app; changes when the logo does. */
export function logoUrl(schoolId: string, brand: Brand): string | null {
  if (!brand.logoKey) return null;
  const base = env().PUBLIC_API_URL.replace(/\/$/, "");
  return `${base}/api/v2/public/schools/${schoolId}/logo?v=${encodeURIComponent(brand.logoVersion ?? "1")}`;
}

/** Brand for JSON storage: drops empty values. */
export function brandJson(b: Brand): Record<string, string> {
  return Object.fromEntries(Object.entries(b).filter(([, v]) => typeof v === "string" && v.length > 0)) as Record<string, string>;
}
