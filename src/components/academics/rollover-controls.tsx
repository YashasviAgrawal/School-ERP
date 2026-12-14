"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, CalendarPlus, Copy, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input } from "@/components/ui/input";
import { assignRollNumbersAction, copyStructureAction, createNextSessionAction } from "@/server/core/academics/actions";
import { MakeCurrentDialog, type SessionLite } from "./session-controls";
import { cn } from "@/lib/utils";

export function CreateNextSessionForm({ suggestion }: { suggestion: { name: string; startDate: string; endDate: string } }) {
  const router = useRouter();
  const [v, setV] = React.useState(suggestion);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <form
      className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await createNextSessionAction(v);
          if (!res.ok) return setError(res.error.message);
          toast.success(`${v.name} created as the upcoming session`);
          router.refresh();
        });
      }}
    >
      <Field label="Name">
        <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <Field label="Starts">
        <Input type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} />
      </Field>
      <Field label="Ends">
        <Input type="date" value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} />
      </Field>
      <Button type="submit" loading={pending}>
        <CalendarPlus /> Create {v.name}
      </Button>
      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger sm:col-span-4">{error}</p>}
    </form>
  );
}

export function CopyStructureForm({ from, to, extras, again }: { from: string; to: string; extras: { key: string; label: string }[]; again: boolean }) {
  const router = useRouter();
  const [opts, setOpts] = React.useState({ sections: true, subjects: true, assignments: true });
  const [picked, setPicked] = React.useState<string[]>(extras.map((e) => e.key));
  const [pending, start] = React.useTransition();
  const items: { key: keyof typeof opts; label: string; hint: string }[] = [
    { key: "sections", label: "Sections, rooms & capacity", hint: `Every section of ${from}, e.g. 7-A, 7-B` },
    { key: "subjects", label: "Subjects for each class", hint: "Names, codes and colours" },
    { key: "assignments", label: "Class & subject teachers, as drafts", hint: "Review them before the year starts" },
  ];
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-3">
        {items.map((i) => (
          <label key={i.key} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition", opts[i.key] && "border-primary/40 bg-primary/5")}>
            <Checkbox checked={opts[i.key]} onCheckedChange={(c) => setOpts({ ...opts, [i.key]: !!c })} aria-label={i.label} className="mt-0.5" />
            <span>
              <span className="block text-sm font-medium">{i.label}</span>
              <span className="block text-xs text-muted-foreground">{i.hint}</span>
            </span>
          </label>
        ))}
        {extras.map((x) => (
          <label key={x.key} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition", picked.includes(x.key) && "border-primary/40 bg-primary/5")}>
            <Checkbox checked={picked.includes(x.key)} onCheckedChange={(c) => setPicked((p) => (c ? [...p, x.key] : p.filter((k) => k !== x.key)))} aria-label={x.label} className="mt-0.5" />
            <span className="text-sm font-medium">{x.label}</span>
          </label>
        ))}
      </div>
      <div>
        <Button
          variant={again ? "outline" : "default"}
          loading={pending}
          disabled={!opts.sections && !opts.subjects && !opts.assignments && !picked.length}
          onClick={() =>
            start(async () => {
              const res = await copyStructureAction({ ...opts, extras: picked });
              if (!res.ok) return void toast.error(res.error.message);
              const d = res.data;
              toast.success(d.sections + d.subjects + d.assignments ? `Copied to ${to}` : "Everything was already copied", {
                description: `${d.sections} sections · ${d.subjects} subjects · ${d.assignments} teacher assignments`,
              });
              router.refresh();
            })
          }
        >
          <Copy /> {again ? "Copy anything new" : `Copy to ${to}`}
        </Button>
      </div>
    </div>
  );
}

export function RollNumbersForm({ sessionId, defaultMode, pendingCount }: { sessionId: string; defaultMode: "alphabetical" | "previous"; pendingCount: number }) {
  const router = useRouter();
  const [mode, setMode] = React.useState(defaultMode);
  const [pending, start] = React.useTransition();
  return (
    <div className="grid gap-3">
      <div role="radiogroup" aria-label="Roll number order" className="grid gap-2 sm:grid-cols-2">
        {[
          { key: "alphabetical" as const, label: "Alphabetical", hint: "1, 2, 3… by first name in each section" },
          { key: "previous" as const, label: "Keep last year's order", hint: "New arrivals go to the end, alphabetically" },
        ].map((o) => (
          <button
            key={o.key}
            role="radio"
            aria-checked={mode === o.key}
            onClick={() => setMode(o.key)}
            className={cn("flex items-start gap-3 rounded-xl border p-3 text-left transition", mode === o.key && "border-primary/40 bg-primary/5")}
          >
            <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", mode === o.key && "border-primary")}>{mode === o.key && <span className="size-2 rounded-full bg-primary" />}</span>
            <span>
              <span className="block text-sm font-medium">{o.label}</span>
              <span className="block text-xs text-muted-foreground">{o.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <div>
        <Button
          variant={pendingCount ? "default" : "outline"}
          loading={pending}
          onClick={() =>
            start(async () => {
              const res = await assignRollNumbersAction(sessionId, mode);
              if (!res.ok) return void toast.error(res.error.message);
              toast.success(`Roll numbers set for ${res.data.students} students in ${res.data.sections} sections`);
              router.refresh();
            })
          }
        >
          <ListOrdered /> {pendingCount ? `Number ${pendingCount} students` : "Re-number all sections"}
        </Button>
      </div>
    </div>
  );
}

export function MakeCurrentButton({ session, current, undecided }: { session: SessionLite; current: SessionLite | null; undecided: number }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}>
        <ArrowRightLeft /> Make {session.name} current
      </Button>
      <MakeCurrentDialog open={open} onOpenChange={setOpen} session={session} current={current} undecided={undecided} redirectTo="/admin/academics/sessions" />
    </>
  );
}
