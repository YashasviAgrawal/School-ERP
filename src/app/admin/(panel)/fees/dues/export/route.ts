import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { exportName, forbidden, listWorkbook, pickedIds, xlsxResponse } from "@/server/core/excel";
import { duesList, type DuesView } from "@/server/modules/fees/view";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/** The dues list as Excel, with its filters (or the students picked). */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return forbidden("The Fees module is not enabled for this school.");
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return forbidden("You don't have permission to see fee dues.");
  if (!ctx.session) return forbidden("There is no session yet.");
  const p = req.nextUrl.searchParams;
  const view = (["overdue", "due", "all"] as DuesView[]).find((v) => v === p.get("view")) ?? "due";
  const ids = pickedIds(p);
  const buf = await withAdmin(async (tx) => {
    const list = await duesList(tx, ctx.school.id, ctx.session!.id, { view, classId: isUuid(p.get("class")) ? p.get("class")! : undefined, sectionId: isUuid(p.get("section")) ? p.get("section")! : undefined, q: p.get("q")?.trim().slice(0, 60) || undefined }, todayISO(ctx.school.timeZone));
    const rows = ids.size ? list.filter((r) => ids.has(r.id)) : list;
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "fees.dues_exported", entity: "student", summary: `Exported fee dues of ${rows.length} student${rows.length === 1 ? "" : "s"} to Excel` });
    return listWorkbook({
      sheet: `Dues ${ctx.session!.name}`,
      columns: [
        { header: "Student", width: 24 },
        { header: "Admission no.", width: 14 },
        { header: "Class", width: 12 },
        { header: "Fees (Rs.)", width: 12, type: "number" },
        { header: "Concession (Rs.)", width: 15, type: "number" },
        { header: "Paid (Rs.)", width: 12, type: "number" },
        { header: "Still due (Rs.)", width: 14, type: "number" },
        { header: "Overdue (Rs.)", width: 13, type: "number" },
        { header: "Late fine (Rs.)", width: 13, type: "number" },
        { header: "Next instalment", width: 16 },
        { header: "Next due", width: 12, type: "date" },
      ],
      rows: rows.map((r) => [r.name, r.admissionNo, r.classLabel, r.payable, r.concession, r.paid, r.due, r.overdue, r.fine, r.next?.name, r.next?.dueDate]),
      timeZone: ctx.school.timeZone,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, `fee-dues-${view}`));
}
