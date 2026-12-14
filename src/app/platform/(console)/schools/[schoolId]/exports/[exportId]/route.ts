import { NextResponse } from "next/server";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { requestMeta } from "@/server/auth/web";
import { openExport } from "@/server/core/data/export";
import { errorResponse, zipResponse } from "@/server/core/data/download";

/** A school's export, downloaded by VPS to hand over; it shows in the school's audit log. */
export async function GET(_req: Request, { params }: { params: Promise<{ schoolId: string; exportId: string }> }) {
  const { schoolId, exportId } = await params;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.schools.manage")) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to download school data." } }, { status: 403 });
  const { ip } = await requestMeta();
  try {
    const file = await withSystem((tx) => openExport(tx, { userId: ctx.user.id, name: ctx.user.name, ip }, schoolId, exportId, "platform"), ctx.user.id);
    return zipResponse(file);
  } catch (e) {
    return errorResponse(e);
  }
}
