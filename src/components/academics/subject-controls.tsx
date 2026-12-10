"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input } from "@/components/ui/input";
import { ColorPicker } from "@/components/common/color-picker";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { copySubjectsAction, createSubjectsAction, deleteSubjectAction, updateSubjectAction } from "@/server/core/academics/actions";
import { cn } from "@/lib/utils";

export const SUBJECT_COLORS = ["#2563eb", "#7c3aed", "#059669", "#ea580c", "#b45309", "#db2777", "#0891b2", "#e11d48", "#65a30d", "#475569"];

type Preset = { name: string; code: string; color: string };

/** Tap presets (filtered for the class's wing) or type a custom subject. */
export function AddSubjectsButton({ sessionId, classId, className, presets, existing, variant = "default" }: { sessionId: string; classId: string; className: string; presets: Preset[]; existing: string[]; variant?: "default" | "outline" }) {
  const router = useRouter();
  const taken = new Set(existing.map((e) => e.toLowerCase()));
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [custom, setCustom] = React.useState<Preset[]>([]);
  const [draft, setDraft] = React.useState<Preset>({ name: "", code: "", color: SUBJECT_COLORS[0] });
  const [pending, start] = React.useTransition();
  const available = presets.filter((p) => !taken.has(p.name.toLowerCase()));
  const total = picked.size + custom.length;

  const reset = () => {
    setPicked(new Set(existing.length ? [] : available.map((p) => p.name)));
    setCustom([]);
    setDraft({ name: "", code: "", color: SUBJECT_COLORS[(existing.length + 3) % SUBJECT_COLORS.length] });
  };
  const addCustom = () => {
    if (draft.name.trim().length < 2) return;
    setCustom((c) => [...c, { ...draft, name: draft.name.trim(), code: draft.code.trim().toUpperCase() }]);
    setDraft({ name: "", code: "", color: SUBJECT_COLORS[(existing.length + custom.length + 4) % SUBJECT_COLORS.length] });
  };

  return (
    <>
      <Button variant={variant} onClick={() => { reset(); setOpen(true); }}>
        <Plus /> Add subjects
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add subjects to {className}</DialogTitle>
            <DialogDescription>Subjects are set per session, so the curriculum can change next year without touching this one.</DialogDescription>
          </DialogHeader>
          {available.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Common subjects</p>
              <div className="flex flex-wrap gap-2">
                {available.map((p) => {
                  const on = picked.has(p.name);
                  return (
                    <button
                      key={p.name}
                      aria-pressed={on}
                      onClick={() =>
                        setPicked((s) => {
                          const n = new Set(s);
                          if (on) n.delete(p.name);
                          else n.add(p.name);
                          return n;
                        })
                      }
                      className={cn("inline-flex h-9 items-center gap-2 rounded-full border px-3 text-sm font-medium transition", on ? "border-transparent text-white shadow-soft" : "bg-card hover:bg-muted")}
                      style={on ? { background: p.color } : undefined}
                    >
                      {on ? <Check className="size-3.5" /> : <span className="size-2.5 rounded-full" style={{ background: p.color }} />}
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="rounded-xl border bg-muted/30 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your own subject</p>
            <div className="grid grid-cols-[1fr_6rem_auto] items-end gap-2">
              <Field label="Name">
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Moral Science" onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addCustom())} />
              </Field>
              <Field label="Code">
                <Input value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="MS" />
              </Field>
              <Button variant="outline" onClick={addCustom} disabled={draft.name.trim().length < 2}>
                <Plus /> Add
              </Button>
            </div>
            <div className="mt-2">
              <ColorPicker value={draft.color} onChange={(c) => setDraft({ ...draft, color: c })} colors={SUBJECT_COLORS} />
            </div>
            {custom.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {custom.map((c) => (
                  <span key={c.name} className="inline-flex h-8 items-center gap-1.5 rounded-full pl-3 pr-1.5 text-sm font-medium text-white" style={{ background: c.color }}>
                    {c.name}
                    <button onClick={() => setCustom((x) => x.filter((y) => y.name !== c.name))} className="rounded-full p-0.5 hover:bg-white/20" aria-label={`Remove ${c.name}`}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              disabled={!total}
              onClick={() =>
                start(async () => {
                  const input = [...presets.filter((p) => picked.has(p.name)), ...custom].map((p) => ({ name: p.name, code: p.code || null, color: p.color }));
                  const res = await createSubjectsAction(sessionId, classId, input);
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success(`${res.data} subject${res.data === 1 ? "" : "s"} added to ${className}`);
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Add {total || ""} subject{total === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SubjectMenu({ subject }: { subject: { id: string; name: string; code: string | null; color: string; isOptional: boolean } }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "delete">(null);
  const [v, setV] = React.useState({ name: subject.name, code: subject.code ?? "", color: subject.color, isOptional: subject.isOptional });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${subject.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            onSelect={() => {
              setV({ name: subject.name, code: subject.code ?? "", color: subject.color, isOptional: subject.isOptional });
              setError(null);
              setDialog("edit");
            }}
          >
            <Pencil /> Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" onSelect={() => setDialog("delete")}>
            <Trash2 /> Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={dialog === "edit"} onOpenChange={(o) => setDialog(o ? "edit" : null)}>
        <DialogContent className="max-w-md">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await updateSubjectAction(subject.id, { name: v.name, code: v.code || null, color: v.color, isOptional: v.isOptional });
                if (!res.ok) return setError(res.error.message);
                toast.success("Subject updated");
                setDialog(null);
                router.refresh();
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Edit {subject.name}</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Field label="Name" required>
                <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
              </Field>
              <Field label="Code">
                <Input value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} />
              </Field>
            </div>
            <Field label="Colour" hint="Used on timetables, the diary and report cards.">
              <ColorPicker value={v.color} onChange={(c) => setV({ ...v, color: c })} colors={SUBJECT_COLORS} />
            </Field>
            <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <span>
                <span className="block text-sm font-medium">Optional subject</span>
                <span className="block text-xs text-muted-foreground">Only some students take it (e.g. Sanskrit or French).</span>
              </span>
              <Switch checked={v.isOptional} onCheckedChange={(c) => setV({ ...v, isOptional: !!c })} />
            </label>
            {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={pending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => setDialog(o ? "delete" : null)}
        title={`Remove ${subject.name}?`}
        description="Its teacher assignments for this session are removed too. Subjects that already have homework or marks can't be removed."
        tone="danger"
        confirmLabel="Remove subject"
        onConfirm={async () => {
          const res = await deleteSubjectAction(subject.id);
          if (res.ok) {
            toast.success(`${subject.name} removed`);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

export function CopySubjectsButton({ sessionId, fromClass, classes }: { sessionId: string; fromClass: { id: string; name: string; subjects: number }; classes: { id: string; name: string; subjects: number; wing: string | null }[] }) {
  const router = useRouter();
  const others = classes.filter((c) => c.id !== fromClass.id);
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [pending, start] = React.useTransition();
  if (!fromClass.subjects || !others.length) return null;
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          const wing = classes.find((c) => c.id === fromClass.id)?.wing;
          setPicked(new Set(others.filter((c) => !c.subjects && c.wing === wing).map((c) => c.id)));
          setOpen(true);
        }}
      >
        <Copy /> Copy to classes
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Copy {fromClass.name}&apos;s subjects</DialogTitle>
            <DialogDescription>Subjects a class already has are skipped, so this is safe to repeat.</DialogDescription>
          </DialogHeader>
          <ul className="grid max-h-80 gap-1 overflow-y-auto">
            {others.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted">
                  <Checkbox
                    checked={picked.has(c.id)}
                    onCheckedChange={(on) =>
                      setPicked((s) => {
                        const n = new Set(s);
                        if (on) n.add(c.id);
                        else n.delete(c.id);
                        return n;
                      })
                    }
                    aria-label={c.name}
                  />
                  <span className="flex-1 text-sm font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{c.subjects ? `${c.subjects} subjects` : "none yet"}</span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              disabled={!picked.size}
              onClick={() =>
                start(async () => {
                  const res = await copySubjectsAction(sessionId, fromClass.id, [...picked]);
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success(res.data ? `${res.data} subjects copied` : "Those classes already had these subjects");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Copy to {picked.size || ""} class{picked.size === 1 ? "" : "es"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
