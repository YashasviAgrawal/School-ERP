import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, BookOpen, Briefcase, CalendarDays, GraduationCap, Hash, Mail, Phone, ShieldCheck } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getStaffProfile } from "@/server/core/people/staff";
import { listRoles } from "@/server/core/rbac/manage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { RolePill } from "@/components/rbac/role-bits";
import { StaffRolesDialog } from "@/components/rbac/staff-roles-dialog";
import { EditStaffButton, StaffMenu, StaffPhoto } from "@/components/people/staff-controls";
import { fmtDate, fmtRelative } from "@/lib/dates";
import { cn, prettyMobile } from "@/lib/utils";

export const metadata = { title: "Staff member" };

export default async function StaffProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("staff.view")) return <NoAccess what="staff" />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await withAdmin(async (tx) => {
    const profile = await getStaffProfile(tx, ctx.school.id, id, ctx.session?.id ?? null);
    return profile ? { profile, roles: ctx.perms.has("roles.manage") ? await listRoles(tx, ctx.school.id) : [] } : null;
  });
  if (!data) notFound();
  const p = data.profile;
  const canManage = ctx.perms.has("staff.manage");
  const isSelf = p.user.id === ctx.user.id;
  const teachingCount = p.classTeacherOf.length + p.subjects.length;
  const bySection = new Map<string, { label: string; subjects: { name: string; color: string; draft: boolean }[] }>();
  for (const t of p.subjects) {
    const e = bySection.get(t.sectionId) ?? { label: t.label, subjects: [] };
    e.subjects.push({ name: t.subject!, color: t.color ?? "#64748b", draft: t.status === "draft" });
    bySection.set(t.sectionId, e);
  }
  const facts = [
    { icon: Phone, label: "Mobile (login)", value: prettyMobile(p.user.mobile), extra: p.user.mobileVerifiedAt ? "Verified" : null },
    { icon: Mail, label: "Email", value: p.user.email },
    { icon: Hash, label: "Employee no.", value: p.staff.employeeNo },
    { icon: CalendarDays, label: "Joined", value: p.staff.joiningDate ? fmtDate(p.staff.joiningDate, "long") : null },
    { icon: BookOpen, label: "Qualifications", value: p.staff.qualifications },
    { icon: Briefcase, label: "Department", value: p.staff.department },
  ];

  return (
    <div>
      <Link href="/admin/staff" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Staff
      </Link>

      <div className="relative mb-6 overflow-hidden rounded-3xl border bg-card shadow-soft">
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent" />
        <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-end">
          <StaffPhoto staffId={p.staff.id} name={p.user.name} src={p.photo} canEdit={canManage} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{p.user.name}</h1>
              {p.staff.status === "inactive" && <Badge tone="neutral">Deactivated</Badge>}
              {isSelf && <Badge tone="primary">You</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {p.staff.designation}
              {p.staff.department ? ` · ${p.staff.department}` : ""} · {p.user.lastLoginAt ? `last seen ${fmtRelative(p.user.lastLoginAt)}` : "hasn't signed in yet"}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p.roles.map((r) => (
                <RolePill key={r.id} name={r.name} color={r.color} />
              ))}
            </div>
          </div>
          {canManage && (
            <div className="flex gap-2">
              <EditStaffButton
                staffId={p.staff.id}
                nameLocked={!!p.user.lastLoginAt}
                initial={{
                  name: p.user.name,
                  email: p.user.email ?? "",
                  employeeNo: p.staff.employeeNo,
                  designation: p.staff.designation,
                  department: p.staff.department ?? "",
                  qualifications: p.staff.qualifications ?? "",
                  joiningDate: p.staff.joiningDate ?? "",
                  gender: p.staff.gender ?? "",
                }}
              />
              <StaffMenu staffId={p.staff.id} userId={p.user.id} name={p.user.name} mobile={p.user.mobile} status={p.staff.status} isSelf={isSelf} teachingCount={teachingCount} />
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <section className="rounded-2xl border bg-card shadow-soft">
          <div className="flex items-center justify-between border-b px-5 py-3">
            <h2 className="text-sm font-semibold">Teaching in {ctx.session?.name ?? "this session"}</h2>
            {ctx.perms.has("assignments.manage") && (
              <Link href="/admin/academics/assignments?view=teachers" className="text-xs font-medium text-primary hover:underline">
                Change assignments
              </Link>
            )}
          </div>
          {teachingCount ? (
            <div className="grid gap-4 p-5">
              {p.classTeacherOf.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <GraduationCap className="size-4 text-primary" />
                  <span className="text-sm">Class teacher of</span>
                  {p.classTeacherOf.map((c) => (
                    <span key={c.sectionId} className={cn("inline-flex h-7 items-center rounded-lg bg-primary/10 px-2.5 text-sm font-semibold text-primary", c.status === "draft" && "border border-dashed border-primary/50 bg-transparent")}>
                      {c.label}
                    </span>
                  ))}
                </div>
              )}
              {bySection.size > 0 && (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {[...bySection.entries()].map(([sid, s]) => (
                    <li key={sid} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
                      <span className="inline-flex h-7 min-w-12 items-center justify-center rounded-lg bg-muted px-2 text-sm font-semibold">{s.label}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {s.subjects.map((x) => (
                          <span key={x.name} className={cn("inline-flex items-center gap-1.5 text-sm", x.draft && "opacity-60")}>
                            <span className="size-2 rounded-full" style={{ background: x.color }} /> {x.name}
                          </span>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                {p.subjects.length} subject{p.subjects.length === 1 ? "" : "s"} across {bySection.size} section{bySection.size === 1 ? "" : "s"}
                {p.classTeacherOf.length ? ` · class teacher of ${p.classTeacherOf.length}` : ""}
              </p>
            </div>
          ) : (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {p.staff.status === "inactive" ? "Deactivated staff don't teach any class." : "Not teaching any class this year yet."}
            </p>
          )}
        </section>

        <div className="grid content-start gap-5">
          <section className="rounded-2xl border bg-card shadow-soft">
            <h2 className="border-b px-5 py-3 text-sm font-semibold">Details</h2>
            <dl className="divide-y">
              {facts.map((f) => (
                <div key={f.label} className="flex items-start gap-3 px-5 py-3">
                  <f.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <dt className="text-xs text-muted-foreground">{f.label}</dt>
                    <dd className={cn("mt-0.5 flex items-center gap-1.5 text-sm", !f.value && "text-muted-foreground/70")}>
                      <span className="truncate tabular-nums">{f.value ?? "Not added"}</span>
                      {"extra" in f && f.extra && <BadgeCheck className="size-4 text-success" aria-label={f.extra} />}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-2xl border bg-card p-5 shadow-soft">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-4 text-primary" />
              <div className="flex-1">
                <p className="text-sm font-semibold">Access</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Roles decide what {p.user.name.split(" ")[0]} can do. Teaching assignments decide which classes.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ctx.perms.has("roles.manage") && p.staff.status === "active" && (
                    <StaffRolesDialog
                      userId={p.user.id}
                      name={p.user.name}
                      roles={data.roles.map(({ id, name, description, color, isSystem, memberCount }) => ({ id, name, description, color, isSystem, memberCount }))}
                      current={p.roles.map((r) => r.id)}
                    />
                  )}
                  {ctx.perms.has("roles.manage") && (
                    <Button variant="ghost" size="sm" asChild>
                      <Link href={`/admin/roles/people/${p.user.id}`}>See exactly what they can do</Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
