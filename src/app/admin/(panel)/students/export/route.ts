import { NextResponse, type NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { getSettings } from "@/server/core/settings";
import { contactVisibility, guardiansOf, listStudents } from "@/server/core/people/students";
import { studentsWorkbook } from "@/server/core/people/import";
import { todayISO } from "@/lib/dates";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The student register as Excel — same filters as the list; parent numbers only where the person may see them. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.view")) return NextResponse.json({ error: { code: "FORBIDDEN", message: "You don't have permission to see students." } }, { status: 403 });
  const p = req.nextUrl.searchParams;
  const scope = ctx.perms.sections("students.view");
  const status = (["active", "left", "alumni", "unplaced"] as const).find((s) => s === p.get("status")) ?? "active";
  const ids = new Set((p.get("ids") ?? "").split(",").filter(Boolean));

  const buf = await withAdmin(async (tx) => {
    const list = await listStudents(tx, ctx.school.id, ctx.session?.id ?? null, scope, {
      q: p.get("q") ?? undefined,
      status,
      classId: p.get("class") ?? undefined,
      sectionId: p.get("section") ?? undefined,
      pageSize: 5000,
    });
    const rows = ids.size ? list.rows.filter((r) => ids.has(r.id)) : list.rows;
    const settings = await getSettings(tx, ctx.school.id);
    const canContact = contactVisibility(ctx.perms, settings["privacy.hideGuardianContactsFromTeachers"]);
    const guardians = await guardiansOf(tx, ctx.school.id, rows.map((r) => r.id));
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "student.exported",
      entity: "student",
      summary: `Exported ${rows.length} student${rows.length === 1 ? "" : "s"} to Excel`,
    });
    return studentsWorkbook(
      rows.map((r) => ({
        ...r,
        guardians: (guardians.get(r.id) ?? []).map((g) => ({ ...g, mobile: canContact(r.sectionId) ? g.mobile : null })),
      })),
      `Students ${ctx.session?.name ?? ""}`,
    );
  });

  const name = `${ctx.school.code}-students-${status}-${todayISO(ctx.school.timeZone)}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: { "Content-Type": XLSX, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
