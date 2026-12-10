import { NextResponse, type NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { structureOverview } from "@/server/core/academics/structure";
import { defaulters, sectionMonth } from "@/server/modules/attendance/service";
import { defaultersWorkbook, monthRegisterWorkbook } from "@/server/modules/attendance/export";
import { isMonth, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const deny = (message: string, status = 403) => NextResponse.json({ error: { code: status === 403 ? "FORBIDDEN" : "VALIDATION", message } }, { status });

/** A class's month register, or the below-threshold list, as Excel. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("attendance") || !ctx.perms.has("attendance.view")) return deny("You don't have permission to see attendance.");
  const session = ctx.session;
  if (!session) return deny("There is no session yet.", 400);
  const p = req.nextUrl.searchParams;
  const scope = ctx.perms.sections("attendance.view");
  const today = todayISO(ctx.school.timeZone);

  if (p.get("kind") === "defaulters") {
    const classId = p.get("class");
    const buf = await withAdmin(async (tx) => {
      let sectionIds = scope === "all" ? undefined : scope;
      if (isUuid(classId)) {
        const cls = (await structureOverview(tx, ctx.school.id, session.id)).find((c) => c.id === classId);
        sectionIds = (cls?.sections ?? []).map((s) => s.id).filter((id) => scope === "all" || scope.includes(id));
      }
      const d = await defaulters(tx, ctx.school.id, session.id, { sectionIds });
      await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "attendance.exported", entity: "attendance", summary: `Exported ${d.rows.length} students below ${d.below}% to Excel` });
      return defaultersWorkbook(d.rows, `${ctx.school.name}, ${session.name}`, d.below);
    });
    return file(buf, `${ctx.school.code}-attendance-below-threshold-${today}.xlsx`);
  }

  const sectionId = p.get("section");
  const month = p.get("month");
  if (!isUuid(sectionId) || !isMonth(month)) return deny("Pick a class and a month.", 400);
  if (scope !== "all" && !scope.includes(sectionId)) return deny("You don't have permission to see this class's attendance.");
  const buf = await withAdmin(async (tx) => {
    const m = await sectionMonth(tx, ctx.school.id, sectionId, month, today);
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "attendance.exported", entity: "section", entityId: sectionId, summary: `Exported ${m.section.label}'s attendance for ${month} to Excel` });
    return { buf: await monthRegisterWorkbook(m, ctx.school.name), label: m.section.label };
  });
  return file(buf.buf, `${ctx.school.code}-attendance-${buf.label}-${month}.xlsx`);
}

function file(buf: Buffer, name: string) {
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": XLSX, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
