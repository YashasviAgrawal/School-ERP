import Link from "next/link";
import { FileSpreadsheet, SearchX, UserCog } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listStaff, staffCounts, suggestEmployeeNo } from "@/server/core/people/staff";
import { listRoles } from "@/server/core/rbac/manage";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { RolePill } from "@/components/rbac/role-bits";
import { ExportButton } from "@/components/common/bulk";
import { StaffGrid } from "@/components/people/staff-grid";
import { AddStaffButton } from "@/components/people/staff-controls";
import { cn } from "@/lib/utils";

export const metadata = { title: "Staff" };

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; role?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("staff.view")) return <NoAccess what="staff" />;
  const status = sp.status === "inactive" ? "inactive" : "active";
  const canManage = ctx.perms.has("staff.manage");
  const data = await withAdmin(async (tx) => {
    const [list, counts, roles, suggested] = await Promise.all([
      listStaff(tx, ctx.school.id, ctx.session?.id ?? null, { q: sp.q, status, roleId: sp.role }),
      staffCounts(tx, ctx.school.id),
      listRoles(tx, ctx.school.id),
      suggestEmployeeNo(tx, ctx.school.id),
    ]);
    return { list, counts, roles, suggested };
  });
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: sp.q, status: sp.status, role: sp.role, ...patch })) if (v) p.set(k, v);
    return `/admin/staff${p.size ? `?${p}` : ""}`;
  };
  const exportHref = href({}).replace("/admin/staff", "/admin/staff/export");
  const chip = (active: boolean, to: string, label: React.ReactNode) => (
    <Link
      href={to}
      scroll={false}
      className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition hover:bg-muted", active && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15")}
    >
      {label}
    </Link>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Staff"
        title="Staff"
        description="Teachers and office staff. Everyone signs in with their own mobile number; roles decide what they can do."
        actions={
          <>
            <ExportButton href={exportHref} />
            {canManage && (
              <>
                <Button variant="outline" asChild>
                  <Link href="/admin/staff/import">
                    <FileSpreadsheet /> Import
                  </Link>
                </Button>
                <AddStaffButton roles={data.roles.map((r) => ({ id: r.id, name: r.name, systemKey: r.systemKey }))} suggestedEmployeeNo={data.suggested} />
              </>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav className="flex flex-wrap gap-1.5" aria-label="Filter staff">
          {chip(status === "active" && !sp.role, href({ status: undefined, role: undefined }), (
            <>
              Active <span className="text-xs tabular-nums opacity-70">{data.counts.active}</span>
            </>
          ))}
          {data.roles
            .filter((r) => r.memberCount > 0)
            .map((r) => (
              <span key={r.id}>{chip(sp.role === r.id, href({ role: sp.role === r.id ? undefined : r.id, status: undefined }), <RolePill name={r.name} color={r.color} className="border-0 bg-transparent p-0" />)}</span>
            ))}
          {data.counts.inactive > 0 &&
            chip(status === "inactive", href({ status: "inactive", role: undefined }), (
              <>
                Deactivated <span className="text-xs tabular-nums opacity-70">{data.counts.inactive}</span>
              </>
            ))}
        </nav>
        <UrlSearch placeholder="Name, employee no., mobile" />
      </div>

      {data.list.length ? (
        <StaffGrid
          rows={data.list.map((s) => ({
            id: s.id,
            name: s.name,
            photo: s.photo,
            designation: s.designation,
            department: s.department,
            roles: s.roles,
            classTeacherOf: s.classTeacherOf,
            subjects: s.subjects,
            lastLoginAt: s.lastLoginAt?.toISOString() ?? null,
          }))}
          roles={data.roles.map((r) => ({ id: r.id, name: r.name, color: r.color }))}
          canAssignRoles={ctx.perms.has("roles.manage")}
          exportHref={exportHref}
        />
      ) : (
        <div className="rounded-2xl border bg-card shadow-soft">
          <EmptyState
            icon={sp.q || sp.role ? SearchX : UserCog}
            title={sp.q || sp.role ? "Nobody matches" : status === "inactive" ? "No deactivated staff" : "No staff yet"}
            description={!sp.q && !sp.role && status === "active" ? "Add teachers one by one, or import everyone from Excel." : undefined}
          />
        </div>
      )}
    </div>
  );
}
