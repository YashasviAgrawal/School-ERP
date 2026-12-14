import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Target, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getRoleDetail, listRoles } from "@/server/core/rbac/manage";
import { ASSIGNED_RULE_TEXT, MODULES } from "@/server/core/rbac/registry";
import { AppError } from "@/server/core/http/errors";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { PermissionMatrix, type MatrixModule } from "@/components/rbac/permission-matrix";
import { RoleActionsMenu } from "@/components/rbac/role-dialogs";
import { RoleTile } from "@/components/rbac/role-bits";

export const metadata = { title: "Edit role" };

export default async function RolePage({ params }: { params: Promise<{ roleId: string }> }) {
  const { roleId } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("roles.manage")) return <NoAccess what="roles & permissions" />;
  const data = await withAdmin(async (tx) => {
    try {
      return { detail: await getRoleDetail(tx, ctx.school.id, roleId), roles: await listRoles(tx, ctx.school.id) };
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      throw e;
    }
  });
  if (!data) notFound();
  const { role, grants, members, locked } = data.detail;
  const lite = data.roles.map(({ id, name, description, color, isSystem, memberCount }) => ({ id, name, description, color, isSystem, memberCount }));

  const modules: MatrixModule[] = MODULES.filter((m) => !m.comingSoon && m.permissions.length).map((m) => ({
    key: m.key,
    name: m.name,
    description: m.description,
    icon: m.icon,
    core: !!m.core,
    enabled: ctx.perms.moduleEnabled(m.key),
    permissions: m.permissions.map((p) => ({ key: p.key, label: p.label, description: p.description, ruleText: p.assigned ? ASSIGNED_RULE_TEXT[p.assigned] : null })),
  }));

  return (
    <div>
      <Link href="/admin/roles" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> All roles
      </Link>
      <div className="mb-6 flex items-start gap-4">
        <RoleTile color={role.color} size={52} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{role.name}</h1>
            {role.isSystem ? <Badge>Built-in</Badge> : <Badge tone="info">Custom</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{role.description ?? "No description yet."}</p>
        </div>
        <RoleActionsMenu role={lite.find((l) => l.id === role.id)!} roles={lite} showEditLink={false} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <PermissionMatrix roleId={role.id} modules={modules} initial={grants} locked={locked} />

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-muted-foreground" /> People with this role
              </h2>
              <span className="text-xs tabular-nums text-muted-foreground">{members.length}</span>
            </div>
            {members.length ? (
              <ul className="-mx-1 max-h-80 space-y-0.5 overflow-y-auto">
                {members.map((m) => (
                  <li key={m.userId}>
                    <Link href={`/admin/roles/people/${m.userId}`} className="flex items-center gap-2.5 rounded-lg px-1 py-1.5 transition hover:bg-muted">
                      <Avatar name={m.name} src={m.photoUrl} size={30} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{m.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {m.designation} · {m.employeeNo}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No one has this role yet.</p>
            )}
            <Link href="/admin/roles/people" className="mt-3 block text-xs font-medium text-primary hover:underline">
              Give this role to someone →
            </Link>
          </Card>
          <Card className="p-4 text-sm">
            <h2 className="mb-3 font-semibold">How scope works</h2>
            <div className="space-y-3 text-xs text-muted-foreground">
              <p className="flex gap-2">
                <Building2 className="mt-0.5 size-3.5 shrink-0 text-foreground/70" />
                <span>
                  <span className="font-medium text-foreground">Whole school</span> — on every class and student.
                </span>
              </p>
              <p className="flex gap-2">
                <Target className="mt-0.5 size-3.5 shrink-0 text-info" />
                <span>
                  <span className="font-medium text-foreground">Assigned only</span> — on the sections and subjects the person is given in Teacher
                  assignments. Class teacher and subject teacher are the same role; assignments make the difference.
                </span>
              </p>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
