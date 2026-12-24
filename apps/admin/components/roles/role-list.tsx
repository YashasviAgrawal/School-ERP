"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, HeartHandshake, Lock, Plus, ShieldCheck } from "lucide-react";
import { ROLE_COLORS, type RoleDetail, type RoleSummary } from "@erp/contracts";
import { Avatar, Badge, Button, PageHeader, Skeleton, pluralize, toast } from "@erp/ui";
import { api } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { RoleFormDialog } from "./role-form";

export function RoleList() {
  return (
    <RequirePermission permission="roles.manage">
      <Roles />
    </RequirePermission>
  );
}

function Roles() {
  const router = useRouter();
  const { data, error, loading, reload } = useApi<RoleSummary[]>("/roles");
  const [creating, setCreating] = React.useState(false);
  const staff = data?.filter((r) => r.audience === "staff") ?? [];
  const families = data?.filter((r) => r.audience !== "staff") ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="Roles & permissions"
        description="A role is a set of permissions. Each person on your staff has one role; change the role and everyone with it changes too."
        actions={
          <Button onClick={() => setCreating(true)} disabled={!data}>
            <Plus /> New role
          </Button>
        }
      />

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Staff roles</h2>
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {staff.map((r) => (
                <li key={r.id}>
                  <RoleCard role={r} />
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="flex h-full min-h-44 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground transition hover:border-primary-ink/40 hover:bg-primary/5 hover:text-primary-ink"
                >
                  <span className="flex size-10 items-center justify-center rounded-xl border bg-card shadow-soft">
                    <Plus className="size-4" />
                  </span>
                  <span className="font-medium">Create a role</span>
                  <span className="max-w-56 text-center text-xs">For a job the defaults don&apos;t fit, like an exam coordinator or a librarian.</span>
                </button>
              </li>
            </ul>
          </section>

          {families.length > 0 && (
            <section className="mt-10">
              <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Families, on the app</h2>
              <div className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-soft sm:flex-row sm:items-center">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-success-soft text-success">
                  <HeartHandshake className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{families.map((r) => r.name).join(" and ")}</div>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Fixed roles. Parents see only their own children, and students only themselves; nothing here can widen that.
                  </p>
                </div>
                <div className="flex gap-2">
                  {families.map((r) => (
                    <Badge key={r.id} tone="outline">
                      {pluralize(r.memberCount, r.name.toLowerCase())}
                    </Badge>
                  ))}
                </div>
              </div>
            </section>
          )}
        </>
      )}

      <RoleFormDialog
        open={creating}
        onOpenChange={setCreating}
        title="New role"
        description="Name the role, then choose its permissions on the next screen."
        initial={{ name: "", description: "", color: ROLE_COLORS[(staff.length + 2) % ROLE_COLORS.length]! }}
        copyOptions={staff}
        submitLabel="Create and choose permissions"
        onSubmit={async (v) => {
          const r = await api.post<RoleDetail>("/roles", { name: v.name, description: v.description || null, color: v.color, copyFrom: v.copyFrom ?? null });
          toast.success(`${r.name} created`);
          router.push(`/roles/${r.id}`);
        }}
      />
    </div>
  );
}

function RoleCard({ role: r }: { role: RoleSummary }) {
  const shown = r.members.slice(0, 4);
  return (
    <Link
      href={`/roles/${r.id}`}
      className="group relative flex h-full min-h-44 flex-col overflow-hidden rounded-2xl border bg-card p-5 shadow-soft transition hover:-translate-y-0.5 hover:border-primary-ink/30 hover:shadow-lifted"
    >
      <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: r.color }} />
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `color-mix(in oklch, ${r.color} 14%, transparent)`, color: r.color }}>
          <ShieldCheck className="size-[18px]" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-semibold">{r.name}</h3>
            {r.key && (
              <Badge tone="neutral" className="shrink-0">
                Default
              </Badge>
            )}
            {!r.editable && <Lock className="size-3.5 shrink-0 text-muted-foreground" />}
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{r.description || "No description yet."}</p>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary-ink" />
      </div>
      <div className="mt-auto flex items-center justify-between gap-3 pt-5">
        <span className="text-sm">
          <span className="font-semibold tabular-nums">{r.permissionCount}</span> <span className="text-muted-foreground">{r.permissionCount === 1 ? "permission" : "permissions"}</span>
        </span>
        {r.memberCount > 0 ? (
          <div className="flex items-center">
            <div className="flex -space-x-2">
              {shown.map((m) => (
                <Avatar key={m.membershipId} name={m.name} size={28} />
              ))}
            </div>
            {r.memberCount > shown.length && <span className="ml-2 text-xs text-muted-foreground">+{r.memberCount - shown.length}</span>}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">Nobody yet</span>
        )}
      </div>
    </Link>
  );
}
