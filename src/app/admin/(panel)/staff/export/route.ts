import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { listStaff } from "@/server/core/people/staff";
import { exportName, forbidden, listWorkbook, pickedIds, xlsxResponse } from "@/server/core/excel";

/** The staff list as Excel: the same filters as the page, or the rows picked. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("staff.view")) return forbidden("You don't have permission to see staff.");
  const p = req.nextUrl.searchParams;
  const status = p.get("status") === "inactive" ? "inactive" : "active";
  const ids = pickedIds(p);
  const buf = await withAdmin(async (tx) => {
    const list = await listStaff(tx, ctx.school.id, ctx.session?.id ?? null, {
      q: p.get("q") ?? undefined,
      status,
      roleId: p.get("role") ?? undefined,
    });
    const rows = ids.size ? list.filter((s) => ids.has(s.id)) : list;
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "staff.exported",
      entity: "staff",
      summary: `Exported ${rows.length} staff to Excel`,
    });
    return listWorkbook({
      sheet: "Staff",
      columns: [
        { header: "Employee No", width: 13 },
        { header: "Name", width: 24 },
        { header: "Designation", width: 18 },
        { header: "Department", width: 16 },
        { header: "Mobile", width: 13 },
        { header: "Email", width: 26 },
        { header: "Roles", width: 26 },
        { header: "Class teacher of", width: 16 },
        { header: "Subjects", width: 30 },
        { header: "Joined", width: 12, type: "date" },
        { header: "Status", width: 11 },
        { header: "Last signed in", width: 17, type: "datetime" },
      ],
      rows: rows.map((s) => [
        s.employeeNo,
        s.name,
        s.designation,
        s.department,
        s.mobile,
        s.email,
        s.roles.map((r) => r.name).join(", "),
        s.classTeacherOf.join(", "),
        s.subjects.join(", "),
        s.joiningDate,
        s.status === "active" ? "Active" : "Deactivated",
        s.lastLoginAt?.toISOString() ?? null,
      ]),
      timeZone: ctx.school.timeZone,
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, status === "inactive" ? "staff-deactivated" : "staff"));
}
