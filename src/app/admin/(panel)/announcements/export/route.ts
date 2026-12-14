import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { canAnnounce, sentList } from "@/server/modules/announcements/service";
import { exportName, forbidden, listWorkbook, xlsxResponse } from "@/server/core/excel";

const STATUS = {
  sent: "Sent",
  scheduled: "Scheduled",
  withdrawn: "Withdrawn",
} as const;

/** Notices as Excel, with who they reached and how many read and acknowledged them. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("announcements")) return forbidden("Announcements are not enabled for this school.");
  if (!canAnnounce(ctx.perms)) return forbidden("You don't have permission to see notices.");
  const p = req.nextUrl.searchParams;
  const tab = (["sent", "scheduled", "withdrawn"] as const).find((t) => t === p.get("tab")) ?? "sent";
  const mine = p.get("mine") === "1";
  const buf = await withAdmin(async (tx) => {
    const rows = await sentList(tx, ctx.school.id, { userId: ctx.user.id, perms: ctx.perms }, { mine, status: tab }, 5000);
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "announcements.exported",
      entity: "announcement",
      summary: `Exported ${rows.length} ${tab} notice${rows.length === 1 ? "" : "s"} to Excel`,
    });
    return listWorkbook({
      sheet: "Notices",
      columns: [
        {
          header: tab === "scheduled" ? "Goes out" : "Sent",
          width: 17,
          type: "datetime",
        },
        { header: "Title", width: 32 },
        { header: "Message", width: 60 },
        { header: "For", width: 24 },
        { header: "From", width: 22 },
        { header: "Urgent", width: 9 },
        { header: "Needs acknowledgement", width: 13 },
        { header: "Status", width: 11 },
        { header: "Parents reached", width: 10, type: "number" },
        { header: "Parents read", width: 10, type: "number" },
        { header: "Parents acknowledged", width: 13, type: "number" },
        { header: "Staff reached", width: 10, type: "number" },
        { header: "Staff read", width: 10, type: "number" },
      ],
      rows: rows.map((r) => [
        r.at,
        r.title,
        r.body,
        r.audience,
        r.senderLabel ? `${r.senderName} (${r.senderLabel})` : r.senderName,
        r.urgent ? "Yes" : "",
        r.needsAck ? "Yes" : "",
        STATUS[r.status],
        r.counts.family.total,
        r.counts.family.read,
        r.needsAck ? r.counts.family.acked : null,
        r.counts.staff.total,
        r.counts.staff.read,
      ]),
      timeZone: ctx.school.timeZone,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, `notices-${tab}`));
}
