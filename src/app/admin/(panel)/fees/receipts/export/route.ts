import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { exportName, forbidden, listWorkbook, pickedIds, xlsxResponse } from "@/server/core/excel";
import { listReceipts } from "@/server/modules/fees/collect";
import { MODE_LABEL } from "@/server/modules/fees/common";
import { receiptFilter } from "@/server/modules/fees/filters";
import { todayISO } from "@/lib/dates";

/** Receipts as Excel, with the page's filters (or the rows picked), up to 10,000: the day book for the accounts. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return forbidden("The Fees module is not enabled for this school.");
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return forbidden("You don't have permission to see receipts.");
  const f = receiptFilter(req.nextUrl.searchParams, todayISO(ctx.school.timeZone));
  const ids = pickedIds(req.nextUrl.searchParams);
  const buf = await withAdmin(async (tx) => {
    const list = await listReceipts(tx, ctx.school.id, f, 10_000);
    const rows = ids.size ? list.filter((r) => ids.has(r.id)) : list;
    await audit(tx, { schoolId: ctx.school.id, actorId: ctx.user.id, actorName: ctx.user.name, surface: "admin", action: "fees.receipts_exported", entity: "fee_payment", summary: `Exported ${rows.length} receipt${rows.length === 1 ? "" : "s"} (${f.from} to ${f.to}) to Excel` });
    return listWorkbook({
      sheet: "Receipts",
      columns: [
        { header: "Receipt no.", width: 24 },
        { header: "Date", width: 12, type: "date" },
        { header: "Student", width: 24 },
        { header: "Admission no.", width: 14 },
        { header: "Amount (Rs.)", width: 13, type: "number" },
        { header: "Paid by", width: 13 },
        { header: "Reference", width: 22 },
        { header: "Received by", width: 20 },
        { header: "Status", width: 11 },
        { header: "Cancelled because", width: 30 },
        { header: "Note", width: 30 },
      ],
      rows: rows.map((r) => [r.receiptNo, r.paidOn, r.student.name, r.student.admissionNo, r.amount, MODE_LABEL[r.mode], r.reference, r.source === "online" ? `${r.collectedByName} (online)` : r.collectedByName, r.status === "paid" ? "Paid" : "Cancelled", r.cancelReason, r.note]),
      timeZone: ctx.school.timeZone,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, `receipts-${f.from}-to-${f.to}`));
}
