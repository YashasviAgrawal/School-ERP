import { randomUUID } from "node:crypto";

/**
 * Every stored file lives under schools/<school_id>/ (tech plan: Files). The
 * school id comes from the signed-in person's token, never from the client.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY = new RegExp(`^schools/(${UUID})/([a-z0-9-]+)/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$`);

export function schoolPrefix(schoolId: string) {
  if (!new RegExp(`^${UUID}$`).test(schoolId)) throw new Error("not a school id");
  return `schools/${schoolId}/`;
}

/** A new, unguessable key for an upload: schools/<id>/<purpose>/<uuid>.<ext> */
export function newKey(schoolId: string, purpose: string, ext: string) {
  return `${schoolPrefix(schoolId)}${purpose}/${randomUUID()}${ext ? `.${ext}` : ""}`;
}

/** The parts of a well-formed key, or null. */
export function parseKey(key: string) {
  const m = KEY.exec(key);
  return m ? { schoolId: m[1]!, purpose: m[2]!, name: m[3]! } : null;
}

/** True when the key is well formed and belongs to this school. */
export function keyBelongsTo(key: string, schoolId: string) {
  const p = parseKey(key);
  return !!p && p.schoolId === schoolId.toLowerCase() && !key.includes("..");
}
