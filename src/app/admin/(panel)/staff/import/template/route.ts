import { NextResponse } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { staffTemplate } from "@/server/core/people/import";

export async function GET() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("staff.manage")) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to add staff." } }, { status: 403 });
  const buf = await withAdmin((tx) => staffTemplate(tx, ctx.school.id));
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${ctx.school.code}-staff-template.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
