import { NextResponse, type NextRequest } from "next/server";
import { getSchoolByCode } from "@/server/core/platform/schools";
import { schoolLogo } from "@/server/core/platform/logo";

/** A school's logo is public (login screens, report cards); nothing else in its folder is. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const school = await getSchoolByCode(code);
  const logo = school ? await schoolLogo(school) : null;
  if (!logo) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(logo.data), {
    headers: { "Content-Type": logo.mime, "Cache-Control": "public, max-age=86400, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
