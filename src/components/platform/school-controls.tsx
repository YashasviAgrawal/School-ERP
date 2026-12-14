"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, KeyRound, Pause, Pencil, Play, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ModuleIcon } from "@/components/rbac/module-icon";
import { SchoolProfileForm, type SchoolProfileValues } from "@/components/common/school-profile-form";
import { cancelDeletionAction, changePlanAction, requestDataExportAction, scheduleDeletionAction, resetPrincipalPasswordAction, setSchoolStatusAction, toggleModuleAction } from "@/server/core/platform/actions";
import { cn } from "@/lib/utils";

export function ModuleSwitches({ schoolId, modules, planModules, canManage }: { schoolId: string; modules: { key: string; name: string; description: string; icon: string; enabled: boolean }[]; planModules: string[]; canManage: boolean }) {
  const router = useRouter();
  const [state, setState] = React.useOptimistic(Object.fromEntries(modules.map((m) => [m.key, m.enabled])), (s: Record<string, boolean>, p: { key: string; on: boolean }) => ({ ...s, [p.key]: p.on }));
  const [, start] = React.useTransition();
  return (
    <ul className="divide-y">
      {modules.map((m) => {
        const on = state[m.key];
        return (
          <li key={m.key} className="flex items-center gap-3 px-5 py-3">
            <span className={cn("flex size-8 items-center justify-center rounded-lg", on ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
              <ModuleIcon name={m.icon} className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-medium">
                {m.name}
                {on && !planModules.includes(m.key) && <span className="rounded-full bg-warning-soft px-1.5 text-[10px] font-semibold text-warning">Add-on</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">{m.description}</p>
            </div>
            <Switch
              checked={on}
              disabled={!canManage}
              aria-label={m.name}
              onCheckedChange={(v) =>
                start(async () => {
                  setState({ key: m.key, on: v });
                  const res = await toggleModuleAction(schoolId, m.key, v);
                  if (!res.ok) toast.error(res.error.message);
                  else toast.success(`${m.name} switched ${v ? "on" : "off"}`);
                  router.refresh();
                })
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

export function StatusButton({ schoolId, name, status }: { schoolId: string; name: string; status: "active" | "onboarding" | "suspended" }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const suspending = status !== "suspended";
  const submit = () =>
    start(async () => {
      const res = await setSchoolStatusAction(schoolId, suspending ? "suspended" : "active", reason);
      if (!res.ok) return setError(res.error.message);
      toast.success(suspending ? `${name} suspended` : `${name} reactivated`);
      setOpen(false);
      router.refresh();
    });
  return (
    <>
      <Button variant={suspending ? "outline" : "success"} onClick={() => { setReason(""); setError(null); setOpen(true); }}>
        {suspending ? <Pause /> : <Play />} {suspending ? "Suspend" : "Reactivate"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{suspending ? `Suspend ${name}?` : `Reactivate ${name}?`}</DialogTitle>
            <DialogDescription>
              {suspending
                ? "Staff are signed out at once and nobody at this school can sign in until you reactivate it. No data is deleted."
                : "Staff, parents and students can sign in again straight away."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason" required hint="Saved in the audit log, visible to the school.">
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={suspending ? "e.g. Subscription unpaid for 60 days" : "e.g. Payment received"} />
          </Field>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant={suspending ? "destructive" : "success"} loading={pending} onClick={submit}>
              {suspending ? "Suspend school" : "Reactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function PlanControl({ schoolId, planKey, plans }: { schoolId: string; planKey: string; plans: { key: string; name: string; modules: string[] }[] }) {
  const router = useRouter();
  const [value, setValue] = React.useState(planKey);
  const [apply, setApply] = React.useState(true);
  const [pending, start] = React.useTransition();
  return (
    <div className="space-y-3">
      <Select value={value} onChange={(e) => setValue(e.target.value)}>
        {plans.map((p) => (
          <option key={p.key} value={p.key}>
            {p.name} · {p.modules.length} modules
          </option>
        ))}
      </Select>
      {value !== planKey && (
        <>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox checked={apply} onCheckedChange={(v) => setApply(!!v)} /> Reset modules to this plan
          </label>
          <Button
            size="sm"
            className="w-full"
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await changePlanAction(schoolId, value, apply);
                if (!res.ok) toast.error(res.error.message);
                else toast.success("Plan changed");
                router.refresh();
              })
            }
          >
            Change plan
          </Button>
        </>
      )}
    </div>
  );
}

export function ResetPasswordButton({ schoolId, userId, name }: { schoolId: string; userId: string; name: string }) {
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<null | { tempPassword: string; mobile: string }>(null);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        loading={pending}
        onClick={() =>
          start(async () => {
            const res = await resetPrincipalPasswordAction(schoolId, userId);
            if (!res.ok) toast.error(res.error.message);
            else setResult(res.data);
          })
        }
      >
        <KeyRound /> Reset password
      </Button>
      <Dialog open={!!result} onOpenChange={(o) => !o && setResult(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New temporary password</DialogTitle>
            <DialogDescription>
              Sent to {name} by SMS ({result?.mobile}). Their other sessions were signed out.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl bg-muted py-4 text-center font-mono text-lg tracking-widest">{result?.tempPassword}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditProfileButton({ schoolId, initial }: { schoolId: string; initial: SchoolProfileValues }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Pencil /> Edit profile
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>School profile</DialogTitle>
          </DialogHeader>
          <SchoolProfileForm initial={initial} mode="platform" schoolId={schoolId} onSaved={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Starts a full export of the school's data on its request; the reason goes in the school's audit log. */
export function ExportDataButton({ schoolId, name }: { schoolId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const submit = () =>
    start(async () => {
      const res = await requestDataExportAction(schoolId, reason);
      if (!res.ok) return setError(res.error.message);
      toast.success("Export started", { description: "It's listed under School data and is usually ready in a minute." });
      setOpen(false);
      router.refresh();
    });
  return (
    <>
      <Button variant="outline" onClick={() => { setReason(""); setError(null); setOpen(true); }}>
        <Download /> Export
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export {name}&apos;s data?</DialogTitle>
            <DialogDescription>
              A full copy of every record as CSV files, with every uploaded file, in one ZIP. It can be downloaded for 7 days. The school&apos;s principal can also make
              one themselves under Settings, School data.
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason" required hint="Saved in the school's audit log, which the school can see.">
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Principal's email of 9 December, before switching systems" />
          </Field>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={submit}>
              <Download /> Start export
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Deleting all of a school's data on its written request: only a suspended school, with the
 * code typed, carried out 30 days later unless cancelled.
 */
export function DeletionControls({
  schoolId,
  name,
  code,
  status,
  dueAt,
  canDelete,
}: {
  schoolId: string;
  name: string;
  code: string;
  status: string;
  dueAt: string | null;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const schedule = () =>
    start(async () => {
      const res = await scheduleDeletionAction(schoolId, reason, typed);
      if (!res.ok) return setError(res.error.message);
      toast.success("Deletion scheduled", { description: `Everything goes on ${new Date(res.data).toLocaleDateString("en-IN", { day: "numeric", month: "long" })} unless cancelled.` });
      setOpen(false);
      router.refresh();
    });
  const cancel = () =>
    start(async () => {
      const res = await cancelDeletionAction(schoolId);
      if (!res.ok) return void toast.error(res.error.message);
      toast.success("Deletion cancelled", { description: "The school stays suspended until you reactivate it." });
      router.refresh();
    });

  if (dueAt)
    return (
      <div className="space-y-3" data-testid="deletion-scheduled">
        <p className="text-sm">
          Everything is deleted on <strong>{new Date(dueAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</strong>. Until then it can be called off.
        </p>
        {canDelete && (
          <Button variant="outline" loading={pending} onClick={cancel}>
            <Undo2 /> Cancel deletion
          </Button>
        )}
      </div>
    );

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Only on the school&apos;s written request. Every record and file is deleted 30 days after you schedule it, with the logins of people who belong to no other school.
        {status !== "suspended" && " Suspend the school first, so nobody is using it."}
      </p>
      {canDelete && (
        <Button variant="outline" className="border-danger/40 text-danger hover:bg-danger-soft" disabled={status !== "suspended"} onClick={() => { setReason(""); setTyped(""); setError(null); setOpen(true); }}>
          <Trash2 /> Delete school data
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete all of {name}&apos;s data?</DialogTitle>
            <DialogDescription>
              In 30 days every student, staff member, register, mark, notice and file of this school is deleted, and cannot be brought back. Make a final export for the
              school first.
            </DialogDescription>
          </DialogHeader>
          <Field label="Who asked, and how" required hint="Kept in the platform log after the school's data is gone.">
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Principal's signed letter of 1 December" />
          </Field>
          <Field label={`Type ${code} to confirm`} required>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="font-mono" />
          </Field>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Keep the data
            </Button>
            <Button variant="destructive" loading={pending} disabled={typed.trim().toUpperCase() !== code.toUpperCase()} onClick={schedule}>
              <Trash2 /> Delete in 30 days
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
