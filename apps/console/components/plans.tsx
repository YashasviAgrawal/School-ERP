"use client";
import * as React from "react";
import { Check, Layers, Pencil, Plus } from "lucide-react";
import { MODULES, MODULE_KEYS, PlanInput, type ModuleKey, type PlanView } from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Switch,
  Textarea,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note, number } from "./bits";
import { ErrorState, ListSkeleton } from "./page-state";

export function Plans() {
  const { is } = useSession();
  const canEdit = is("super_admin");
  const { data, error, reload } = useApi<PlanView[]>("/platform/plans");
  const [editing, setEditing] = React.useState<PlanView | "new" | null>(null);

  return (
    <div>
      <PageHeader
        eyebrow="Schools"
        title="Plans & modules"
        description="What a school can use. A school on a smaller plan keeps its roles as they are; what the plan leaves out is switched off until it moves back."
        actions={
          canEdit && (
            <Button onClick={() => setEditing("new")}>
              <Plus /> New plan
            </Button>
          )
        }
      />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={3} />
      ) : data.length === 0 ? (
        <Card>
          <EmptyState icon={Layers} title="No plans yet" description="Make the first plan before setting up a school." />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          {data.map((p) => (
            <Card key={p.id} className={cn(!p.active && "opacity-70")}>
              <CardContent className="flex h-full flex-col p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold tracking-tight">{p.name}</h3>
                      {!p.active && <Badge tone="outline">Not offered</Badge>}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{p.code}</div>
                  </div>
                  {canEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                      <Pencil />
                    </Button>
                  )}
                </div>
                {p.description && <p className="mt-2 text-sm text-muted-foreground">{p.description}</p>}
                <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                  {MODULE_KEYS.map((m) => (
                    <li
                      key={m}
                      className={cn(
                        "flex items-center gap-2",
                        !p.modules.includes(m) && "text-muted-foreground/60 line-through decoration-muted-foreground/30",
                      )}
                    >
                      <Check className={cn("size-3.5", p.modules.includes(m) ? "text-success" : "text-transparent")} /> {MODULES[m]}
                    </li>
                  ))}
                </ul>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
                  <span>
                    {p.limits.students ? `Up to ${number(p.limits.students)} students` : "No student limit"}
                    {p.limits.smsPerMonth !== undefined && ` · ${number(p.limits.smsPerMonth)} SMS a month`}
                  </span>
                  <span className="font-medium text-foreground">
                    {p.schools} {p.schools === 1 ? "school" : "schools"}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <PlanDialog plan={editing} onClose={() => setEditing(null)} onSaved={reload} />
    </div>
  );
}

type Form = { code: string; name: string; description: string; modules: ModuleKey[]; students: string; sms: string; active: boolean };

function formOf(p: PlanView | "new" | null): Form {
  if (!p || p === "new") return { code: "", name: "", description: "", modules: ["people", "academics"], students: "", sms: "", active: true };
  return {
    code: p.code,
    name: p.name,
    description: p.description ?? "",
    modules: p.modules as ModuleKey[],
    students: p.limits.students ? String(p.limits.students) : "",
    sms: p.limits.smsPerMonth !== undefined ? String(p.limits.smsPerMonth) : "",
    active: p.active,
  };
}

function PlanDialog({ plan, onClose, onSaved }: { plan: PlanView | "new" | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = React.useState<Form>(() => formOf(plan));
  const [last, setLast] = React.useState(plan);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (plan !== last) {
    setLast(plan);
    setF(formOf(plan));
    setError(null);
  }
  const isNew = plan === "new";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = {
      code: f.code,
      name: f.name,
      description: f.description || undefined,
      modules: f.modules,
      limits: { students: f.students ? Number(f.students) : undefined, smsPerMonth: f.sms ? Number(f.sms) : undefined },
      active: f.active,
    };
    const parsed = PlanInput.safeParse(body);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the plan.");
    setBusy(true);
    try {
      if (isNew) await api.post("/platform/plans", body);
      else if (plan)
        await api.patch(`/platform/plans/${plan.id}`, {
          name: body.name,
          description: body.description,
          modules: body.modules,
          limits: body.limits,
          active: body.active,
        });
      toast.success(isNew ? "Plan made" : "Plan saved");
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (m: ModuleKey, on: boolean) => setF((p) => ({ ...p, modules: on ? [...p.modules, m] : p.modules.filter((x) => x !== m) }));

  return (
    <Dialog open={Boolean(plan)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{isNew ? "New plan" : `Edit ${f.name}`}</DialogTitle>
            <DialogDescription>
              {isNew ? "Pick what schools on this plan can use." : "Taking a module out switches it off for every school on this plan, at once."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Standard" autoFocus />
            </Field>
            <Field label="Code" hint={isNew ? "Small letters and dashes; can't change later." : "Can't change."}>
              <Input
                value={f.code}
                onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })}
                disabled={!isNew}
                className="font-mono"
                placeholder="standard"
              />
            </Field>
            <Field label="Description" className="sm:col-span-2">
              <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={2} maxLength={300} />
            </Field>
          </div>
          <div>
            <div className="mb-2 text-sm font-medium">Modules</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODULE_KEYS.map((m) => (
                <label key={m} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition hover:bg-muted">
                  <Checkbox checked={f.modules.includes(m)} onCheckedChange={(v) => toggle(m, v === true)} />
                  {MODULES[m]}
                </label>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Most students" hint="Empty for no limit.">
              <Input value={f.students} onChange={(e) => setF({ ...f, students: e.target.value.replace(/\D/g, "") })} inputMode="numeric" />
            </Field>
            <Field label="SMS a month" hint="Empty for no limit.">
              <Input value={f.sms} onChange={(e) => setF({ ...f, sms: e.target.value.replace(/\D/g, "") })} inputMode="numeric" />
            </Field>
          </div>
          <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 text-sm">
            <span>
              <span className="font-medium">Offered to new schools</span>
              <span className="block text-xs text-muted-foreground">Schools already on it stay on it either way.</span>
            </span>
            <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} />
          </label>
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {isNew ? "Make plan" : "Save plan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
