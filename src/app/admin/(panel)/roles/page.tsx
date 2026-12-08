import Link from "next/link";
import { ArrowRight, Baby, Lock, Target, UsersRound } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listRoles } from "@/server/core/rbac/manage";
import { ALL_PERMISSIONS } from "@/server/core/rbac/registry";
import { PageHeader } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { Avatar, Progress } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { NewRoleButton, NewRoleTile, RoleActionsMenu } from "@/components/rbac/role-dialogs";
import { RoleTile } from "@/components/rbac/role-bits";
import { RolesTabs } from "@/components/rbac/roles-tabs";

export const metadata = { title: "Roles & permissions" };

export default async function RolesPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("roles.manage")) return <NoAccess what="roles & permissions" />;
  const roles = await withAdmin((tx) => listRoles(tx, ctx.school.id));
  const total = ALL_PERMISSIONS.length;
  const lite = roles.map(({ id, name, description, color, isSystem, memberCount }) => ({ id, name, description, color, isSystem, memberCount }));

  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="Roles & permissions"
        description="A role decides what someone can do. For teachers, their class and subject assignments decide on which classes."
        actions={<NewRoleButton roles={lite} />}
      />
      <RolesTabs active="roles" roleCount={roles.length} />

      <div className="mb-6 grid gap-3 md:grid-cols-3">
        {[
          { icon: UsersRound, title: "Roles say what", text: "Turn permissions on or off for each role. A person can have several roles." },
          { icon: Target, title: "Assignments say where", text: "“Assigned only” limits a permission to the sections and subjects a teacher is given." },
          { icon: Lock, title: "Always safe", text: "The Principal keeps every permission, and every change is written to the audit log." },
        ].map((t) => (
          <div key={t.title} className="flex gap-3 rounded-2xl border bg-card/60 p-4">
            <t.icon className="mt-0.5 size-4 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">{t.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t.text}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {roles.map((r) => (
          <article key={r.id} className="group relative flex flex-col rounded-2xl border bg-card p-5 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lifted">
            <div className="flex items-start gap-3">
              <RoleTile color={r.color} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link href={`/admin/roles/${r.id}`} className="font-semibold tracking-tight after:absolute after:inset-0">
                    {r.name}
                  </Link>
                  {r.isSystem ? <Badge>Built-in</Badge> : <Badge tone="info">Custom</Badge>}
                </div>
                <p className="mt-1 line-clamp-2 min-h-8 text-xs text-muted-foreground">{r.description ?? "No description"}</p>
              </div>
              <div className="relative z-10">
                <RoleActionsMenu role={lite.find((l) => l.id === r.id)!} roles={lite} />
              </div>
            </div>
            <div className="mt-5">
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">Permissions</span>
                <span className="font-medium tabular-nums">
                  {r.permissionCount} / {total}
                </span>
              </div>
              <Progress value={(r.permissionCount / total) * 100} color={r.color} />
            </div>
            <div className="mt-5 flex items-center justify-between border-t pt-4">
              {r.memberCount ? (
                <div className="flex items-center">
                  <div className="flex -space-x-1.5">
                    {r.members.slice(0, 5).map((m) => (
                      <Avatar key={m.userId} name={m.name} src={m.photoUrl} size={28} />
                    ))}
                  </div>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {r.memberCount} {r.memberCount === 1 ? "person" : "people"}
                  </span>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">No one yet</span>
              )}
              <span className="flex items-center gap-1 text-xs font-medium text-primary">
                Open <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" />
              </span>
            </div>
          </article>
        ))}
        <NewRoleTile roles={lite} />
      </div>

      <h2 className="mb-3 mt-10 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Fixed roles</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { icon: UsersRound, name: "Parent", text: "Sees only their own children: attendance, diary, results, notices and requests. Never another family's data." },
          { icon: Baby, name: "Student", text: "Same view as the parent, read-only. Student login is off for your school (change it in School settings)." },
        ].map((f) => (
          <div key={f.name} className="flex gap-3 rounded-2xl border border-dashed bg-card/50 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <f.icon className="size-5" />
            </span>
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold">
                {f.name} <Lock className="size-3 text-muted-foreground" />
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{f.text}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
