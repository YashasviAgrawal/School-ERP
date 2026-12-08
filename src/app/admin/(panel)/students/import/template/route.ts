import { NextResponse, type NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { studentTemplate } from "@/server/core/people/import";

/** The Excel template, with this school's classes and sections as drop-downs. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.import")) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to import students." } }, { status: 403 });
  const sessionId = req.nextUrl.searchParams.get("session");
  const session = ctx.sessions.find((s) => s.id === sessionId) ?? ctx.currentSession ?? ctx.session;
  if (!session) return NextResponse.json({ error: { code: "NO_SESSION", message: "Create an academic session first." } }, { status: 409 });
  const buf = await withAdmin((tx) => studentTemplate(tx, ctx.school.id, session.id));
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${ctx.school.code}-students-template-${session.name}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
