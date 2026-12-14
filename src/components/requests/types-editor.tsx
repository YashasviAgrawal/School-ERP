"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Input, Select } from "@/components/ui/input";
import { KIND_STYLE } from "@/components/requests/styles";
import { saveRequestTypeAction } from "@/server/modules/requests/actions";
import { cn } from "@/lib/utils";

type Route = "class_teacher" | "office";
type TypeRow = { id: string; kind: keyof typeof KIND_STYLE; name: string; description: string | null; route: Route; active: boolean; open: number };

/** What parents can ask for, and who handles each kind (class teacher or office). */
export function TypesEditor({ types }: { types: TypeRow[] }) {
  return (
    <div className="space-y-3">
      {types.map((t) => (
        <TypeCard key={t.id} t={t} />
      ))}
      <NewType />
    </div>
  );
}

function TypeCard({ t }: { t: TypeRow }) {
  const router = useRouter();
  const [name, setName] = React.useState(t.name);
  const [description, setDescription] = React.useState(t.description ?? "");
  const [route, setRoute] = React.useState<Route>(t.route);
  const [active, setActive] = React.useState(t.active);
  const [pending, start] = React.useTransition();
  const dirty = name !== t.name || description !== (t.description ?? "") || route !== t.route || active !== t.active;
  const K = KIND_STYLE[t.kind];
  const save = (next?: { active: boolean }) =>
    start(async () => {
      const res = await saveRequestTypeAction(t.id, { name, description: description || null, route, active: next?.active ?? active });
      if (!res.ok) {
        if (next) setActive(t.active);
        return void toast.error(res.error.message);
      }
      toast.success(next ? (next.active ? `“${name}” is on` : `“${name}” is off`) : "Saved", { description: next && !next.active ? "Parents can't raise it any more. Open requests carry on." : undefined });
      router.refresh();
    });
  return (
    <section className={cn("rounded-2xl border bg-card p-4 shadow-soft transition", !active && "bg-muted/40")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", K.tone, !active && "grayscale")}>
          <K.icon className="size-5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1.4fr_180px]">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Name" className="font-medium" />
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={160} placeholder="A line to help parents pick it" aria-label="Description" />
          <Select value={route} onChange={(e) => setRoute(e.target.value as Route)} aria-label="Goes to">
            <option value="class_teacher">Class teacher</option>
            <option value="office">School office</option>
          </Select>
        </div>
        <Switch
          checked={active}
          onCheckedChange={(v) => {
            setActive(v);
            if (!dirty) save({ active: v });
          }}
          aria-label={active ? "Switch off" : "Switch on"}
          className="mt-2"
        />
      </div>
      <div className="mt-2 flex items-center gap-3 pl-[52px] text-xs text-muted-foreground">
        <span>
          {t.kind === "query" ? "Plain question form" : `${K.label} form`}
          {t.open > 0 && ` · ${t.open} open`}
        </span>
        {dirty && (
          <Button size="sm" className="ml-auto" loading={pending} disabled={name.trim().length < 3} onClick={() => save()}>
            Save
          </Button>
        )}
      </div>
    </section>
  );
}

function NewType() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [route, setRoute] = React.useState<Route>("office");
  const [pending, start] = React.useTransition();
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed p-4 text-sm font-medium text-muted-foreground transition hover:border-primary/40 hover:text-primary">
        <Plus className="size-4" /> Add a request type
      </button>
    );
  return (
    <section className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <p className="text-sm font-semibold">New request type</p>
      <p className="text-xs text-muted-foreground">Parents fill a plain question form for it, e.g. “Transport change” or “ID card replacement”.</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_180px]">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Name, e.g. Transport change" aria-label="Name" autoFocus />
        <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={160} placeholder="A line to help parents pick it" aria-label="Description" />
        <Select value={route} onChange={(e) => setRoute(e.target.value as Route)} aria-label="Goes to">
          <option value="class_teacher">Class teacher</option>
          <option value="office">School office</option>
        </Select>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          loading={pending}
          disabled={name.trim().length < 3}
          onClick={() =>
            start(async () => {
              const res = await saveRequestTypeAction(null, { name, description: description || null, route, active: true });
              if (!res.ok) return void toast.error(res.error.message);
              toast.success(`Added “${name}”`);
              setOpen(false);
              setName("");
              setDescription("");
              router.refresh();
            })
          }
        >
          Add type
        </Button>
      </div>
    </section>
  );
}
