import { NextResponse } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { examMarksheet } from "@/server/modules/assessments/results";
import { marksheetWorkbook } from "@/server/modules/assessments/export";
import { isUuid } from "@/lib/utils";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Every student's marks in every paper of the exam, one sheet per class. */
export async function GET(_req: Request, { params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("exams") || (!ctx.perms.has("exams.manage") && !ctx.perms.has("marks.publish")))
    return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to export exam marks." } }, { status: 403 });
  if (!isUuid(examId)) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Exam not found." } }, { status: 404 });
  const out = await withAdmin(async (tx) => {
    const m = await examMarksheet(tx, ctx.school.id, examId).catch(() => null);
    if (!m) return null;
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "exams.exported", entity: "exam", entityId: examId, summary: `Exported the ${m.exam.name} marksheet to Excel` });
    return { buf: await marksheetWorkbook(m, ctx.school.name), name: m.exam.name };
  });
  if (!out) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Exam not found." } }, { status: 404 });
  const file = `${ctx.school.code}-${out.name.replace(/[^\w-]+/g, "-")}-marksheet.xlsx`;
  return new NextResponse(new Uint8Array(out.buf), { headers: { "Content-Type": XLSX, "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" } });
}
