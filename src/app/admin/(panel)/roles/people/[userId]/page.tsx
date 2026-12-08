import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Check, LayoutDashboard, Minus, PowerOff, Target, UserCheck } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { effectiveAccess, listRoles } from "@/server/core/rbac/manage";
import { AppError } from "@/server/core/http/errors";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { ModuleIcon } from "@/components/rbac/module-icon";
import { RolePill } from "@/components/rbac/role-bits";
import { StaffRolesDialog } from "@/components/rbac/staff-roles-dialog";
import { cn } from "@/lib/utils";

export const metadata = { title: "Staff access" };

export default async function PersonAccessPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("roles.manage")) return <NoAccess what="roles & permissions" />;
  const data = await withAdmin(async (tx) => {
    try {
      return {
        access: await effectiveAccess(tx, ctx.school.id, userId, ctx.currentSession?.id ?? null),
        roles: await listRoles(tx, ctx.school.id),
      };
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      throw e;
    }
  });
  if (!data) notFound();
  const { access } = data;
  const lite = data.roles.map(({ id, name, description, color, isSystem, memberCount }) => ({ id, name, description, color, isSystem, memberCount }));
  const granted = access.modules.flatMap((m) => m.permissions).filter((p) => p.effective).length;
  const hasAssignments = access.assignments.classTeacherOf.length || access.assignments.subjects.length;

  return (
    <div>
      <Link href="/admin/roles/people" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Staff access
      </Link>

      <Card className="mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <Avatar name={access.member.name} src={access.member.photoUrl} size={60} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{access.member.name}</h1>
          <p className="text-sm text-muted-foreground">
            {access.member.designation} · {access.member.employeeNo}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {access.roles.length ? access.roles.map((r) => <RolePill key={r.id} name={r.name} color={r.color} />) : <Badge tone="warning">No role</Badge>}
          </div>
        </div>
        <StaffRolesDialog userId={userId} name={access.member.name} roles={lite} current={access.roles.map((r) => r.id)} size="md" variant="default" />
      </Card>

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <UserCheck className="size-3.5" /> Permissions in effect
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{granted}</p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <LayoutDashboard className="size-3.5" /> Apps they can use
          </p>
          <p className="mt-2 text-sm font-medium">{[access.canUseAdminPanel && "Admin panel", access.roles.length && "Teacher app"].filter(Boolean).join(" · ") || "None"}</p>
        </Card>
        <Card className="p-4">
          <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Target className="size-3.5" /> Teaching assignments ({ctx.currentSession?.name ?? "no session"})
          </p>
          {hasAssignments ? (
            <div className="mt-2 space-y-1 text-sm">
              {access.assignments.classTeacherOf.length > 0 && (
                <p>
                  <span className="text-muted-foreground">Class teacher:</span> <span className="font-medium">{access.assignments.classTeacherOf.join(", ")}</span>
                </p>
              )}
              {access.assignments.subjects.map((s) => (
                <p key={s.subject}>
                  <span className="text-muted-foreground">{s.subject}:</span> <span className="font-medium">{s.sections.join(", ")}</span>
                </p>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">None — “Assigned only” permissions cover no classes.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {access.modules.map((m) => (
          <Card key={m.key} className={cn("overflow-hidden", !m.enabled && "opacity-70")}>
            <header className="flex items-center gap-3 border-b bg-muted/30 px-4 py-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ModuleIcon name={m.icon} className="size-4" />
              </span>
              <h2 className="flex-1 text-sm font-semibold">{m.name}</h2>
              {!m.enabled && (
                <Badge tone="warning">
                  <PowerOff /> Module off
                </Badge>
              )}
            </header>
            <ul className="divide-y">
              {m.permissions.map((p) => (
                <li key={p.key} className="flex items-start gap-3 px-4 py-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                      !p.effective ? "bg-muted text-muted-foreground" : p.scope === "school" ? "bg-success-soft text-success" : "bg-info-soft text-info",
                    )}
                  >
                    {p.effective ? p.scope === "school" ? <Check className="size-3" /> : <Target className="size-3" /> : <Minus className="size-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm", !p.effective && "text-muted-foreground")}>{p.label}</p>
                    {p.effective && (
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        {p.scope === "school" ? (
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="size-3" /> Whole school
                          </span>
                        ) : (
                          <span className="text-info">{p.rule}</span>
                        )}
                        {p.via.length > 0 && <span>· via {p.via.map((v) => v.name).join(", ")}</span>}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
