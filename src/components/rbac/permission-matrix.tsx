"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Info, Lock, PowerOff, Search, Target, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/misc";
import { inputClass } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setRolePermissionsAction } from "@/server/core/rbac/actions";
import { ModuleIcon } from "./module-icon";

type Scope = "school" | "assigned";
export type MatrixModule = {
  key: string;
  name: string;
  description: string;
  icon: string;
  core: boolean;
  enabled: boolean;
  permissions: { key: string; label: string; description?: string; ruleText: string | null }[];
};

function sameGrants(a: Record<string, Scope>, b: Record<string, Scope>) {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

export function PermissionMatrix({
  roleId,
  modules,
  initial,
  locked,
}: {
  roleId: string;
  modules: MatrixModule[];
  initial: Record<string, Scope>;
  locked: boolean;
}) {
  const router = useRouter();
  const [grants, setGrants] = React.useState(initial);
  const [saved, setSaved] = React.useState(initial);
  const [query, setQuery] = React.useState("");
  const [pending, start] = React.useTransition();
  const dirty = !sameGrants(grants, saved);
  const changes = React.useMemo(() => {
    const keys = new Set([...Object.keys(grants), ...Object.keys(saved)]);
    return [...keys].filter((k) => grants[k] !== saved[k]).length;
  }, [grants, saved]);
  const total = modules.reduce((n, m) => n + m.permissions.length, 0);
  const on = Object.keys(grants).length;

  // Warn before leaving with unsaved changes.
  React.useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const q = query.trim().toLowerCase();
  const visible = modules
    .map((m) => ({
      ...m,
      permissions: q && !m.name.toLowerCase().includes(q) ? m.permissions.filter((p) => `${p.label} ${p.description ?? ""} ${p.key}`.toLowerCase().includes(q)) : m.permissions,
    }))
    .filter((m) => m.permissions.length);

  const toggle = (key: string, value: boolean) =>
    setGrants((g) => {
      const next = { ...g };
      if (value) next[key] = saved[key] ?? "school";
      else delete next[key];
      return next;
    });

  const setModule = (m: MatrixModule, value: boolean) =>
    setGrants((g) => {
      const next = { ...g };
      for (const p of m.permissions) {
        if (value) next[p.key] = next[p.key] ?? saved[p.key] ?? "school";
        else delete next[p.key];
      }
      return next;
    });

  const save = () =>
    start(async () => {
      const res = await setRolePermissionsAction(roleId, grants);
      if (!res.ok) {
        toast.error("Couldn't save", { description: res.error.message });
        return;
      }
      setSaved(grants);
      toast.success("Permissions saved", { description: "They apply the next time each person opens a page." });
      router.refresh();
    });

  return (
    <div className="pb-24">
      {locked && (
        <div className="mb-4 flex gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>
            <span className="font-semibold">The Principal role always has every permission</span>, including those added by new modules later. This keeps
            at least one person able to run the school. Create a custom role if you need a principal with less access.
          </p>
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a permission…" className={cn(inputClass, "pl-9 pr-8")} />
          {query && (
            <button onClick={() => setQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Clear">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">{on}</span> of {total} permissions on
        </p>
      </div>

      <div className="space-y-4">
        {visible.map((m) => {
          const count = m.permissions.filter((p) => grants[p.key]).length;
          const all = count === m.permissions.length;
          return (
            <section key={m.key} className={cn("overflow-hidden rounded-2xl border bg-card shadow-soft", !m.enabled && "bg-muted/30")}>
              <header className="flex items-center gap-3 border-b bg-muted/30 px-4 py-3 sm:px-5">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", m.enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                  <ModuleIcon name={m.icon} className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold tracking-tight">{m.name}</h3>
                    {!m.enabled && (
                      <Tooltip content="Your school's plan doesn't include this module yet. These permissions do nothing until it's switched on.">
                        <Badge tone="warning">
                          <PowerOff /> Module off
                        </Badge>
                      </Tooltip>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{m.description}</p>
                </div>
                <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                  {count}/{m.permissions.length}
                </span>
                {!locked && (
                  <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span className="hidden sm:inline">All</span>
                    <Switch checked={all} onCheckedChange={(v) => setModule(m, v)} aria-label={`All ${m.name} permissions`} />
                  </label>
                )}
              </header>
              <ul className="divide-y">
                {m.permissions.map((p) => {
                  const scope = grants[p.key];
                  const changed = grants[p.key] !== saved[p.key];
                  return (
                    <li key={p.key} className={cn("flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5", changed && "bg-warning-soft/40")}>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                        <Switch
                          className="mt-0.5"
                          checked={!!scope}
                          disabled={locked}
                          onCheckedChange={(v) => toggle(p.key, v)}
                          aria-label={p.label}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{p.label}</span>
                          {p.description && <span className="mt-0.5 block text-xs text-muted-foreground">{p.description}</span>}
                          {scope === "assigned" && p.ruleText && (
                            <span className="mt-1 flex items-center gap-1 text-xs font-medium text-info">
                              <Target className="size-3" /> {p.ruleText}
                            </span>
                          )}
                        </span>
                      </label>
                      <div className="pl-12 sm:pl-0">
                        {scope && p.ruleText ? (
                          <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs font-medium" role="radiogroup" aria-label={`Scope for ${p.label}`}>
                            {(["school", "assigned"] as const).map((s) => (
                              <button
                                key={s}
                                type="button"
                                role="radio"
                                aria-checked={scope === s}
                                disabled={locked}
                                onClick={() => setGrants((g) => ({ ...g, [p.key]: s }))}
                                className={cn(
                                  "rounded-md px-2.5 py-1.5 transition",
                                  scope === s ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {s === "school" ? "Whole school" : "Assigned only"}
                              </button>
                            ))}
                          </div>
                        ) : scope ? (
                          <span className="text-xs font-medium text-muted-foreground">Whole school</span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {!visible.length && (
          <div className="flex items-center gap-2 rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
            <Info className="size-4" /> No permission matches “{query}”.
          </div>
        )}
      </div>

      {!locked && (
        <div
          className={cn(
            "fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 transition-all duration-300 lg:pl-64",
            dirty ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
          )}
        >
          <div className="flex w-full max-w-2xl items-center gap-3 rounded-2xl border bg-popover/95 p-2.5 pl-4 shadow-lifted backdrop-blur">
            <span className="size-2 rounded-full bg-warning" />
            <p className="flex-1 text-sm">
              <span className="font-semibold">{changes}</span> unsaved {changes === 1 ? "change" : "changes"}
            </p>
            <Button variant="ghost" size="sm" onClick={() => setGrants(saved)} disabled={pending}>
              <Undo2 /> Discard
            </Button>
            <Button size="sm" onClick={save} loading={pending}>
              Save changes
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
