"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LifeBuoy, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ModuleIcon } from "@/components/rbac/module-icon";
import { endSupportAction, openSupportAction, updateClientAction, updatePlanModulesAction } from "@/server/core/platform/actions";
import { cn } from "@/lib/utils";

export function PlanModulesEditor({ planKey, modules, all, canEdit }: { planKey: string; modules: string[]; all: { key: string; name: string; icon: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = React.useState(new Set(modules));
  const [pending, start] = React.useTransition();
  const dirty = picked.size !== modules.length || modules.some((m) => !picked.has(m));
  return (
    <div>
      <ul className="space-y-1.5">
        {all.map((m) => (
          <li key={m.key}>
            <label className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition", canEdit && "cursor-pointer hover:bg-muted", !picked.has(m.key) && "text-muted-foreground")}>
              <Checkbox
                checked={picked.has(m.key)}
                disabled={!canEdit}
                onCheckedChange={(v) =>
                  setPicked((s) => {
                    const n = new Set(s);
                    if (v) n.add(m.key);
                    else n.delete(m.key);
                    return n;
                  })
                }
              />
              <ModuleIcon name={m.icon} className="size-4" />
              {m.name}
            </label>
          </li>
        ))}
      </ul>
      {canEdit && dirty && (
        <Button
          size="sm"
          className="mt-3 w-full"
          loading={pending}
          onClick={() =>
            start(async () => {
              const res = await updatePlanModulesAction(planKey, [...picked]);
              if (!res.ok) toast.error(res.error.message);
              else toast.success("Plan saved", { description: "Existing schools keep their modules until you change their plan." });
              router.refresh();
            })
          }
        >
          Save plan
        </Button>
      )}
    </div>
  );
}

type Client = { id: string; name: string; minSupportedVersion: string; latestVersion: string; storeUrl: string | null; active: boolean };
export function ClientEditButton({ client }: { client: Client }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(client);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label={`Edit ${client.name}`} onClick={() => { setV(client); setError(null); setOpen(true); }}>
        <Pencil />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{client.name}</DialogTitle>
            <DialogDescription>
              Apps older than the minimum version are asked to update before they can continue. <span className="font-mono">{client.id}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" className="sm:col-span-2">
              <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
            <Field label="Minimum supported version">
              <Input value={v.minSupportedVersion} className="font-mono" onChange={(e) => setV({ ...v, minSupportedVersion: e.target.value })} />
            </Field>
            <Field label="Latest version">
              <Input value={v.latestVersion} className="font-mono" onChange={(e) => setV({ ...v, latestVersion: e.target.value })} />
            </Field>
            <Field label="Store link" className="sm:col-span-2">
              <Input value={v.storeUrl ?? ""} placeholder="https://play.google.com/store/apps/details?id=…" onChange={(e) => setV({ ...v, storeUrl: e.target.value })} />
            </Field>
            <label className="flex items-center gap-3 text-sm sm:col-span-2">
              <Switch checked={v.active} onCheckedChange={(active) => setV({ ...v, active })} /> Active — new logins allowed
            </label>
          </div>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await updateClientAction(client.id, v);
                  if (!res.ok) return setError(res.error.message);
                  toast.success("App client saved");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function OpenSupportForm({ schools, defaultSchoolId }: { schools: { id: string; name: string; code: string }[]; defaultSchoolId?: string }) {
  const [v, setV] = React.useState({ schoolId: defaultSchoolId ?? "", reason: "", ticketRef: "", minutes: 60 });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await openSupportAction(v);
          if (res && !res.ok) setError(res.error.message);
        });
      }}
    >
      <Field label="School" required>
        <Select value={v.schoolId} onChange={(e) => setV({ ...v, schoolId: e.target.value })}>
          <option value="">Choose a school…</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.code})
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Why do you need access?" required hint="The school sees this reason in its own audit log.">
        <Textarea rows={3} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="e.g. Principal reported missing students in 7-B after import" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ticket reference">
          <Input value={v.ticketRef} onChange={(e) => setV({ ...v, ticketRef: e.target.value })} placeholder="e.g. SUP-1042" />
        </Field>
        <Field label="Duration">
          <Select value={String(v.minutes)} onChange={(e) => setV({ ...v, minutes: Number(e.target.value) })}>
            <option value="30">30 minutes</option>
            <option value="60">1 hour</option>
            <option value="240">4 hours</option>
          </Select>
        </Field>
      </div>
      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" loading={pending}>
        <LifeBuoy /> Open read-only access
      </Button>
    </form>
  );
}

export function EndSupportButton({ grantId, redirectTo }: { grantId: string; redirectTo?: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await endSupportAction(grantId);
          if (!res.ok) toast.error(res.error.message);
          else toast.success("Support access closed");
          if (redirectTo) router.push(redirectTo);
          else router.refresh();
        })
      }
    >
      <X /> End access
    </Button>
  );
}
