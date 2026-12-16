"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Lock, PackageX, Pencil, Search, ShieldCheck, Trash2, Users } from "lucide-react";
import { ALL_PERMISSIONS, MODULES, PERMISSION_GROUPS, inPlan, type GrantScope, type RoleDetail } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Skeleton,
  Switch,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { RoleFormDialog } from "./role-form";

type Grants = Record<string, GrantScope>;

/** The role's grants the editor can change: those inside the school's plan. */
const planGrants = (r: RoleDetail): Grants => Object.fromEntries(Object.entries(r.grants).filter(([k]) => inPlan(k, r.modules)));

const same = (a: Grants, b: Grants) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

export function RoleEditor({ id }: { id: string }) {
  return (
    <RequirePermission permission="roles.manage">
      <Editor id={id} />
    </RequirePermission>
  );
}

function Editor({ id }: { id: string }) {
  const router = useRouter();
  const session = useSession();
  const { data: role, error, loading, reload, setData } = useApi<RoleDetail>(`/roles/${id}`);
  // edits belong to the version of the role they were made on; a fresh copy from the server starts clean
  const [edit, setEdit] = React.useState<{ base?: RoleDetail; grants: Grants }>({ grants: {} });
  const [filter, setFilter] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const saved = React.useMemo(() => (role ? planGrants(role) : {}), [role]);
  const draft = role && edit.base === role ? edit.grants : saved;
  const setDraft = (fn: (d: Grants) => Grants) => setEdit({ base: role, grants: fn(draft) });
  const dirty = Boolean(role) && !same(saved, draft);

  // don't lose changes to a closed tab
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !role) return <EditorSkeleton />;

  const locked = !role.editable;
  const q = filter.trim().toLowerCase();
  const onCount = Object.keys(draft).length;

  const set = (key: string, scope: GrantScope | null) =>
    setDraft((d) => {
      const next = { ...d };
      if (scope) next[key] = scope;
      else delete next[key];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const out = await api.put<RoleDetail>(`/roles/${role.id}/permissions`, { grants: draft });
      setData(out);
      toast.success(`Saved. Everyone with ${out.name} has the new permissions now.`);
      if (out.id === session.me?.role.id) await session.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pb-24">
      <Link href="/roles" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> All roles
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div
            className="flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-soft"
            style={{ backgroundColor: `color-mix(in oklch, ${role.color} 14%, transparent)`, color: role.color }}
          >
            <ShieldCheck className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{role.name}</h1>
              {role.key && <Badge>Default role</Badge>}
              {locked && (
                <Badge tone="outline">
                  <Lock /> Fixed
                </Badge>
              )}
            </div>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{role.description || "No description yet."}</p>
          </div>
        </div>
        {!locked && (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil /> Edit details
            </Button>
            {!role.key && (
              <Tooltip content={role.memberCount > 0 ? `Give its ${pluralize(role.memberCount, "person", "people")} another role first` : "Delete this role"}>
                <span>
                  <Button variant="outline" size="icon" aria-label="Delete role" disabled={role.memberCount > 0} onClick={() => setDeleting(true)}>
                    <Trash2 className="text-danger" />
                  </Button>
                </span>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      {locked && (
        <Note tone="info" className="mb-6" title="Families' access is fixed">
          {role.name}s see only what belongs to them: a parent their own children, a student themselves. Their access comes from the link to a student, not from permissions.
        </Note>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          {!locked && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a permission, e.g. fees or marks" className="h-10 pl-9" aria-label="Find a permission" />
            </div>
          )}

          {PERMISSION_GROUPS.map((g) => {
            const perms = ALL_PERMISSIONS.filter((p) => p.group === g.key && (!q || p.label.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)));
            if (perms.length === 0) return null;
            const available = g.module === "core" || role.modules.includes(g.module);
            const on = perms.filter((p) => draft[p.key]).length;
            const disabled = locked || !available;
            return (
              <Card key={g.key} className={cn("overflow-hidden", !available && "bg-muted/30")}>
                <div className="flex items-start justify-between gap-4 border-b px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{g.name}</h2>
                      {!available && (
                        <Badge tone="warning">
                          <PackageX /> Not in your plan
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {available ? g.description : `${MODULES[g.module as keyof typeof MODULES] ?? g.name} isn't part of your school's plan, so nobody here can use these yet.`}
                    </p>
                  </div>
                  {!disabled && (
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
                        {on} of {perms.length}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const allOn = on === perms.length;
                          setDraft((d) => {
                            const next = { ...d };
                            for (const p of perms) {
                              if (allOn) delete next[p.key];
                              else next[p.key] ??= "all";
                            }
                            return next;
                          });
                        }}
                      >
                        {on === perms.length ? "Turn all off" : "Turn all on"}
                      </Button>
                    </div>
                  )}
                </div>
                <ul className="divide-y">
                  {perms.map((p) => {
                    const scope = draft[p.key];
                    const held = available ? scope : role.grants[p.key];
                    return (
                      <li key={p.key} className={cn("flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center", disabled && "opacity-70")}>
                        <label htmlFor={`perm-${p.key}`} className={cn("min-w-0 flex-1", !disabled && "cursor-pointer")}>
                          <div className="text-sm font-medium">{p.label}</div>
                          {p.description && <div className="mt-0.5 text-[13px] text-muted-foreground">{p.description}</div>}
                        </label>
                        <div className="flex items-center gap-3 self-end sm:self-auto">
                          {p.assignable && held && <ScopePicker value={held} disabled={disabled} onChange={(s) => set(p.key, s)} />}
                          <Switch id={`perm-${p.key}`} checked={Boolean(held)} disabled={disabled} onCheckedChange={(v) => set(p.key, v ? "all" : null)} aria-label={p.label} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <Card className="p-5">
            <div className="text-sm text-muted-foreground">Switched on</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">{onCount}</div>
            <div className="mt-1 text-xs text-muted-foreground">of {ALL_PERMISSIONS.filter((p) => inPlan(p.key, role.modules)).length} in your plan</div>
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Users className="size-4 text-muted-foreground" /> {role.memberCount === 0 ? "Nobody has this role" : `Given to ${pluralize(role.memberCount, "person", "people")}`}
              </div>
            </div>
            {role.members.length > 0 && (
              <ul className="mt-3 space-y-2">
                {role.members.slice(0, 8).map((m) => (
                  <li key={m.membershipId} className="flex items-center gap-2.5 text-sm">
                    <Avatar name={m.name} size={26} />
                    <span className="truncate">{m.name}</span>
                  </li>
                ))}
                {role.members.length > 8 && <li className="text-xs text-muted-foreground">and {role.members.length - 8} more</li>}
              </ul>
            )}
            {role.audience === "staff" && (
              <Button asChild variant="soft" size="sm" className="mt-4 w-full">
                <Link href={`/team?roleId=${role.id}`}>Manage in Team access</Link>
              </Button>
            )}
          </Card>
          <p className="px-1 text-xs leading-relaxed text-muted-foreground">
            &ldquo;Own classes&rdquo; limits a permission to the sections and subjects a teacher is assigned to. Every change here is written to the audit log.
          </p>
        </aside>
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-4 lg:pl-68">
          <div className="mx-auto flex max-w-3xl animate-fade-in items-center justify-between gap-3 rounded-2xl border bg-card/95 px-4 py-3 shadow-lifted backdrop-blur">
            <span className="text-sm">
              <span className="font-medium">Unsaved changes</span>
              <span className="hidden text-muted-foreground sm:inline"> · they apply to everyone with this role</span>
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setEdit({ grants: {} })} disabled={saving}>
                Discard
              </Button>
              <Button onClick={() => void save()} loading={saving}>
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}

      <RoleFormDialog
        open={editing}
        onOpenChange={setEditing}
        title="Edit role"
        description="The name and colour show wherever this role appears."
        initial={{ name: role.name, description: role.description ?? "", color: role.color }}
        submitLabel="Save"
        onSubmit={async (v) => {
          const out = await api.patch<RoleDetail>(`/roles/${role.id}`, { name: v.name, description: v.description || null, color: v.color });
          setData(out);
          toast.success("Role updated");
          if (out.id === session.me?.role.id) await session.reload();
        }}
      />

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {role.name}?</DialogTitle>
            <DialogDescription>Nobody has this role, so nobody loses access. The audit log keeps a record of it.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-6">
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                try {
                  await api.delete(`/roles/${role.id}`);
                  toast.success(`${role.name} deleted`);
                  router.replace("/roles");
                } catch (e) {
                  toast.error(errorMessage(e));
                  setDeleting(false);
                }
              }}
            >
              Delete role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScopePicker({ value, onChange, disabled }: { value: GrantScope; onChange: (s: GrantScope) => void; disabled?: boolean }) {
  const opts: { v: GrantScope; label: string; tip: string }[] = [
    { v: "all", label: "All classes", tip: "Every class and section in the school" },
    { v: "assigned", label: "Own classes", tip: "Only the sections and subjects the person teaches" },
  ];
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label="Which classes">
      {opts.map((o) => (
        <Tooltip key={o.v} content={o.tip}>
          <button
            type="button"
            role="radio"
            aria-checked={value === o.v}
            disabled={disabled}
            onClick={() => onChange(o.v)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition",
              value === o.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-24" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-12 rounded-2xl" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-80" />
        </div>
      </div>
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-56 rounded-2xl" />
      ))}
    </div>
  );
}
