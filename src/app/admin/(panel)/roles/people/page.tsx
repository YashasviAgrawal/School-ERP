import Link from "next/link";
import { ChevronRight, SearchX } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listRoles, listStaffAccess } from "@/server/core/rbac/manage";
import { EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Avatar } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { RolePill } from "@/components/rbac/role-bits";
import { RolesTabs } from "@/components/rbac/roles-tabs";
import { StaffRolesDialog } from "@/components/rbac/staff-roles-dialog";
import { cn } from "@/lib/utils";

export const metadata = { title: "Staff access" };

export default async function StaffAccessPage({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  const { q = "", role = "" } = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("roles.manage")) return <NoAccess what="roles & permissions" />;
  const { people, roles } = await withAdmin(async (tx) => ({ people: await listStaffAccess(tx, ctx.school.id), roles: await listRoles(tx, ctx.school.id) }));
  const lite = roles.map(({ id, name, description, color, isSystem, memberCount }) => ({ id, name, description, color, isSystem, memberCount }));
  const byId = new Map(roles.map((r) => [r.id, r]));

  const needle = q.toLowerCase();
  const noRole = people.filter((p) => !p.roleIds.length).length;
  const list = people.filter(
    (p) =>
      (!needle || `${p.name} ${p.employeeNo} ${p.designation}`.toLowerCase().includes(needle)) &&
      (!role || (role === "none" ? !p.roleIds.length : p.roleIds.includes(role))),
  );
  const chip = (value: string, label: React.ReactNode, count: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (value) params.set("role", value);
    return (
      <Link
        key={value || "all"}
        href={`/admin/roles/people${params.size ? `?${params}` : ""}`}
        scroll={false}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition hover:bg-muted",
          role === value && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15",
        )}
      >
        {label} <span className="tabular-nums text-muted-foreground">{count}</span>
      </Link>
    );
  };

  return (
    <div>
      <PageHeader eyebrow="Settings" title="Roles & permissions" description="Give each staff member one or more roles, and check exactly what they can do." />
      <RolesTabs active="people" staffCount={people.length} roleCount={roles.length} />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <UrlSearch placeholder="Search by name or employee ID" />
        <div className="flex flex-wrap gap-1.5">
          {chip("", "Everyone", people.length)}
          {roles.map((r) =>
            chip(
              r.id,
              <>
                <span className="size-1.5 rounded-full" style={{ background: r.color }} />
                {r.name}
              </>,
              r.memberCount,
            ),
          )}
          {noRole > 0 && chip("none", "No role", noRole)}
        </div>
      </div>

      {list.length ? (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
          <Table>
            <THead>
              <TR>
                <TH>Staff member</TH>
                <TH>Roles</TH>
                <TH className="w-px text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {list.map((p) => (
                <TR key={p.userId}>
                  <TD>
                    <Link href={`/admin/roles/people/${p.userId}`} className="flex items-center gap-3">
                      <Avatar name={p.name} src={p.photoUrl} size={36} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium hover:underline">
                          {p.name}
                          {p.userId === ctx.user.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {p.designation} · {p.employeeNo}
                        </span>
                      </span>
                    </Link>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      {p.roleIds.length ? (
                        p.roleIds.map((id) => byId.get(id)).filter(Boolean).map((r) => <RolePill key={r!.id} name={r!.name} color={r!.color} />)
                      ) : (
                        <span className="text-xs text-warning">No role — can&apos;t sign in to staff apps</span>
                      )}
                    </div>
                  </TD>
                  <TD className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <StaffRolesDialog userId={p.userId} name={p.name} roles={lite} current={p.roleIds} />
                      <Button asChild size="icon-sm" variant="ghost" aria-label={`View ${p.name}'s access`}>
                        <Link href={`/admin/roles/people/${p.userId}`}>
                          <ChevronRight />
                        </Link>
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      ) : (
        <div className="rounded-2xl border bg-card">
          <EmptyState icon={SearchX} title="No staff match" description="Try another name, or clear the role filter." />
        </div>
      )}
    </div>
  );
}
