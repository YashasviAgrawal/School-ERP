import type { NextRequest } from "next/server";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { auditLogs } from "@/server/core/audit/schema";
import { exportName, forbidden, listWorkbook, xlsxResponse } from "@/server/core/excel";

const MAX = 10_000;
const SURFACE: Record<string, string> = {
  admin: "Admin panel",
  teacher: "Teacher app",
  family: "Parent app",
  platform: "VPS support",
  system: "System",
};

/** The audit log as Excel, newest first, with the page's search applied (up to 10,000 entries). */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("audit.view")) return forbidden("You don't have permission to see the audit log.");
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 80) ?? "";
  const buf = await withAdmin(async (tx) => {
    const rows = await tx
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.schoolId, ctx.school.id), q ? or(ilike(auditLogs.action, `%${q}%`), ilike(auditLogs.summary, `%${q}%`), ilike(auditLogs.actorName, `%${q}%`)) : undefined))
      .orderBy(desc(auditLogs.createdAt))
      .limit(MAX);
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "audit.exported",
      entity: "audit_log",
      summary: `Exported ${rows.length} audit entries to Excel${q ? ` (search: ${q})` : ""}`,
    });
    return listWorkbook({
      sheet: "Audit log",
      columns: [
        { header: "When", width: 17, type: "datetime" },
        { header: "Who", width: 22 },
        { header: "Where", width: 13 },
        { header: "Action", width: 26 },
        { header: "What happened", width: 60 },
        { header: "Reason", width: 30 },
        { header: "IP address", width: 15 },
      ],
      rows: rows.map((r) => [r.createdAt.toISOString(), r.actorName, SURFACE[r.surface ?? ""] ?? r.surface, r.action, r.summary, r.reason, r.ip]),
      timeZone: ctx.school.timeZone,
      note: rows.length === MAX ? `Only the newest ${MAX.toLocaleString("en-IN")} entries. Search to narrow it down, or ask VPS support for a full school data export.` : undefined,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, "audit-log"));
}
