import { ApiError } from "@erp/api-client";

export type FieldErrors = Record<string, string>;

type Schema<T> = {
  safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } };
};

/**
 * Check a form with the API's own schema (packages/contracts), so the same
 * rule gives the same message before and after sending. Errors are keyed by
 * path: "name", "guardians.0.phone".
 */
export function check<T>(schema: Schema<T>, value: unknown): { ok: true; data: T } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(value);
  if (r.success) return { ok: true, data: r.data };
  return { ok: false, errors: issuesToErrors(r.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }))) };
}

/** The first message for each field; a 422 from the API carries the same list. */
export function issuesToErrors(issues: { path: string; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) out[i.path || "_"] ??= i.message;
  return out;
}

/** Field errors from an API refusal, when it says which field. */
export function apiFieldErrors(e: unknown): FieldErrors | null {
  if (!(e instanceof ApiError) || e.status !== 422 || !Array.isArray(e.details)) return null;
  const issues = (e.details as unknown[]).filter(
    (d): d is { path: string; message: string } => typeof d === "object" && d !== null && "path" in d && "message" in d,
  );
  return issues.length ? issuesToErrors(issues) : null;
}

/** "" → undefined, for optional fields the API wants left out rather than empty. */
export const orUndef = (v: string) => (v.trim() ? v.trim() : undefined);
/** "" → null, for fields a person can clear. */
export const orNull = (v: string) => (v.trim() ? v.trim() : null);
