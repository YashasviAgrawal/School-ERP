import { NextResponse } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { requestMeta } from "@/server/auth/web";
import { openExport } from "@/server/core/data/export";
import { errorResponse, zipResponse } from "@/server/core/data/download";

/** The school's full export, for someone allowed to download all school data. Audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ exportId: string }> }) {
  const { exportId } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("data.export")) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to download all school data." } }, { status: 403 });
  const { ip } = await requestMeta();
  try {
    const file = await withAdmin((tx) => openExport(tx, { userId: ctx.user.id, name: ctx.user.name, ip }, ctx.school.id, exportId, "admin"));
    return zipResponse(file);
  } catch (e) {
    return errorResponse(e);
  }
}
