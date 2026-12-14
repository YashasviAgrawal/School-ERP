import { withTenant } from "@/server/db/tenant";
import { getSetting } from "@/server/core/settings";
import { readStoredFile } from "@/server/core/files";
import type { School } from "./schools";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** A school's uploaded logo, read from the school's own folder only (null when there is none). */
export async function schoolLogo(school: Pick<School, "id" | "logoUrl">): Promise<{ data: Buffer; mime: string } | null> {
  if (!school.logoUrl) return null;
  const key = await withTenant({ schoolId: school.id }, (tx) => getSetting(tx, school.id, "branding.logoKey"));
  if (!key || !key.startsWith(`${school.id}/`)) return null;
  try {
    const data = await readStoredFile(key);
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    return { data, mime: MIME[ext] ?? "image/png" };
  } catch {
    return null;
  }
}
