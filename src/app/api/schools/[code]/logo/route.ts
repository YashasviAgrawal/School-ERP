import { NextResponse, type NextRequest } from "next/server";
import { withTenant } from "@/server/db/tenant";
import { getSchoolByCode } from "@/server/core/platform/schools";
import { getSetting } from "@/server/core/settings";
import { readStoredFile } from "@/server/core/files";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** A school's logo is public (login screens, report cards); nothing else in its folder is. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const school = await getSchoolByCode(code);
  if (!school?.logoUrl) return new NextResponse(null, { status: 404 });
  const key = await withTenant({ schoolId: school.id }, (tx) => getSetting(tx, school.id, "branding.logoKey"));
  if (!key || !key.startsWith(`${school.id}/`)) return new NextResponse(null, { status: 404 });
  try {
    const data = await readStoredFile(key);
    const ext = key.split(".").pop()?.toLowerCase() ?? "";
    return new NextResponse(new Uint8Array(data), {
      headers: { "Content-Type": MIME[ext] ?? "image/png", "Cache-Control": "public, max-age=86400, immutable", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
