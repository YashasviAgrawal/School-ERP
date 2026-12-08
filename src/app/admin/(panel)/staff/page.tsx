import Link from "next/link";
import { ChevronRight, FileSpreadsheet, SearchX, UserCog } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listStaff, staffCounts, suggestEmployeeNo } from "@/server/core/people/staff";
import { listRoles } from "@/server/core/rbac/manage";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { RolePill } from "@/components/rbac/role-bits";
import { AddStaffButton } from "@/components/people/staff-controls";
import { fmtRelative } from "@/lib/dates";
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
          canManage && (
            <>
              <Button variant="outline" asChild>
                <Link href="/admin/staff/import">
                  <FileSpreadsheet /> Import
                </Link>
              </Button>
              <AddStaffButton roles={data.roles.map((r) => ({ id: r.id, name: r.name, systemKey: r.systemKey }))} suggestedEmployeeNo={data.suggested} />
            </>
          )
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
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.list.map((s) => (
            <li key={s.id}>
              <Link href={`/admin/staff/${s.id}`} className="group flex h-full flex-col rounded-2xl border bg-card p-4 shadow-soft transition hover:border-primary/40 hover:shadow-lifted">
                <div className="flex items-start gap-3">
                  <Avatar name={s.name} src={s.photo} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold group-hover:text-primary">{s.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {s.designation}
                      {s.department ? ` · ${s.department}` : ""}
                    </p>
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {s.roles.length ? s.roles.map((r) => <RolePill key={r.id} name={r.name} color={r.color} />) : <span className="text-xs text-warning">No role — can’t do anything yet</span>}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs text-muted-foreground">
                  {s.classTeacherOf.length > 0 && <span className="font-medium text-foreground">Class teacher {s.classTeacherOf.join(", ")}</span>}
                  {s.subjects.length > 0 && <span>{s.subjects.slice(0, 3).join(", ")}{s.subjects.length > 3 ? ` +${s.subjects.length - 3}` : ""}</span>}
                  <span className="ml-auto inline-flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", s.lastLoginAt ? "bg-success" : "bg-muted-foreground/40")} />
                    {s.lastLoginAt ? `Seen ${fmtRelative(s.lastLoginAt)}` : "Not signed in yet"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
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
