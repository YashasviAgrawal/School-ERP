import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { KIND_LABEL, REQUEST_KINDS, STATUS_LABEL, schoolList, type RequestKind } from "@/server/modules/requests/service";
import { exportName, forbidden, listWorkbook, pickedIds, xlsxResponse } from "@/server/core/excel";

/** Parent requests as Excel: the same view and filters as the page (or the rows picked), up to 5,000. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("requests")) return forbidden("The Requests module is not enabled for this school.");
  if (!ctx.perms.has("requests.act")) return forbidden("You don't have permission to see parent requests.");
  const p = req.nextUrl.searchParams;
  const view = (["open", "closed", "all"] as const).find((v) => v === p.get("view")) ?? "open";
  const kind = (REQUEST_KINDS as readonly string[]).includes(p.get("kind") ?? "") ? (p.get("kind") as RequestKind) : undefined;
  const route = p.get("route") === "office" || p.get("route") === "class_teacher" ? (p.get("route") as "office" | "class_teacher") : undefined;
  const ids = pickedIds(p);
  const buf = await withAdmin(async (tx) => {
    const list = await schoolList(tx, ctx.school.id, ctx.perms, { view, kind, route, q: p.get("q")?.trim().slice(0, 60) || undefined }, 5000);
    const rows = ids.size ? list.filter((r) => ids.has(r.id)) : list;
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "requests.exported",
      entity: "request",
      summary: `Exported ${rows.length} parent request${rows.length === 1 ? "" : "s"} to Excel`,
    });
    return listWorkbook({
      sheet: "Requests",
      columns: [
        { header: "Child", width: 22 },
        { header: "Class", width: 8 },
        { header: "Kind", width: 18 },
        { header: "Request", width: 22 },
        { header: "Details", width: 50 },
        { header: "From", width: 12, type: "date" },
        { header: "To", width: 12, type: "date" },
        { header: "Raised by", width: 20 },
        { header: "Raised", width: 17, type: "datetime" },
        { header: "Goes to", width: 14 },
        { header: "Status", width: 11 },
        { header: "Decided", width: 17, type: "datetime" },
      ],
      rows: rows.map((r) => [
        r.student.name,
        r.student.label,
        KIND_LABEL[r.kind],
        r.type,
        r.summary,
        r.fromDate,
        r.toDate,
        r.raisedBy,
        r.createdAt,
        r.route === "office" ? "Office" : "Class teacher",
        STATUS_LABEL[r.status],
        r.decidedAt,
      ]),
      timeZone: ctx.school.timeZone,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, `requests-${view}`));
}
