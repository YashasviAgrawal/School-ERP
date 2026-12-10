"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, LayoutList, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/misc";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import {
  addStandardClassesAction,
  createClassAction,
  createSectionsAction,
  deleteClassAction,
  deleteSectionAction,
  moveClassAction,
  updateClassAction,
  updateSectionAction,
} from "@/server/core/academics/actions";
import { cn } from "@/lib/utils";

type Wing = "pre_primary" | "primary" | "middle" | "secondary" | "senior_secondary";
const WING_LABEL: Record<Wing, string> = { pre_primary: "Pre-primary", primary: "Primary", middle: "Middle", secondary: "Secondary", senior_secondary: "Senior secondary" };

/* ------------------------------------------------------- standard classes */

export function AddStandardClassesButton({ standard, existing, size = "md", label = "Add standard classes" }: { standard: { name: string; wing: Wing }[]; existing: string[]; size?: "md" | "lg"; label?: string }) {
  const router = useRouter();
  const have = new Set(existing.map((e) => e.toLowerCase()));
  const missing = standard.filter((c) => !have.has(c.name.toLowerCase()));
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [pending, start] = React.useTransition();
  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  const wings = [...new Set(standard.map((c) => c.wing))];

  return (
    <>
      <Button size={size} variant={existing.length ? "outline" : "default"} disabled={!missing.length} onClick={() => { setPicked(new Set(missing.filter((m) => m.wing !== "pre_primary").map((m) => m.name))); setOpen(true); }}>
        <LayoutList /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add classes</DialogTitle>
            <DialogDescription>Classes are set up once and reused every year. Pick the ones your school runs — you can rename them later.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {wings.map((w) => {
              const items = standard.filter((c) => c.wing === w);
              const all = items.filter((c) => !have.has(c.name.toLowerCase())).every((c) => picked.has(c.name));
              return (
                <div key={w}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{WING_LABEL[w]}</p>
                    <button
                      className="text-xs font-medium text-primary hover:underline"
                      onClick={() =>
                        setPicked((p) => {
                          const n = new Set(p);
                          for (const c of items) {
                            if (have.has(c.name.toLowerCase())) continue;
                            if (all) n.delete(c.name);
                            else n.add(c.name);
                          }
                          return n;
                        })
                      }
                    >
                      {all ? "Clear" : "Select all"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {items.map((c) => {
                      const exists = have.has(c.name.toLowerCase());
                      const on = exists || picked.has(c.name);
                      return (
                        <button
                          key={c.name}
                          disabled={exists}
                          onClick={() => toggle(c.name)}
                          aria-pressed={on}
                          className={cn(
                            "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition",
                            on ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted",
                            exists && "cursor-default opacity-50",
                          )}
                        >
                          {on && <Check className="size-3.5" />} {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              disabled={!picked.size}
              onClick={() =>
                start(async () => {
                  const res = await addStandardClassesAction([...picked]);
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success(`${res.data} classes added`);
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Add {picked.size || ""} class{picked.size === 1 ? "" : "es"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------ class form */

type ClassValues = { name: string; shortName: string; wing: Wing | "" };

function ClassForm({ open, onOpenChange, classId, initial }: { open: boolean; onOpenChange: (o: boolean) => void; classId?: string; initial: ClassValues }) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const input = { name: v.name, shortName: v.shortName, wing: v.wing || null };
              const res = classId ? await updateClassAction(classId, input) : await createClassAction(input);
              if (!res.ok) return setError(res.error.message);
              toast.success(classId ? "Class updated" : `${v.name} added`);
              onOpenChange(false);
              router.refresh();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{classId ? "Edit class" : "Add a class"}</DialogTitle>
            <DialogDescription>The short name is used in labels like 7-B.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field label="Name" required>
              <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Class 6" autoFocus />
            </Field>
            <Field label="Short name" required>
              <Input value={v.shortName} onChange={(e) => setV({ ...v, shortName: e.target.value })} placeholder="6" />
            </Field>
          </div>
          <Field label="Wing">
            <Select value={v.wing} onChange={(e) => setV({ ...v, wing: e.target.value as Wing })}>
              <option value="">—</option>
              {Object.entries(WING_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {classId ? "Save" : "Add class"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewClassButton() {
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState(0);
  return (
    <>
      <Button variant="outline" onClick={() => { setKey((k) => k + 1); setOpen(true); }}>
        <Plus /> Custom class
      </Button>
      <ClassForm key={key} open={open} onOpenChange={setOpen} initial={{ name: "", shortName: "", wing: "" }} />
    </>
  );
}

export function ClassMenu({ cls, first, last }: { cls: { id: string; name: string; shortName: string; wing: Wing | null }; first: boolean; last: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "delete">(null);
  const [, start] = React.useTransition();
  const move = (direction: "up" | "down") =>
    start(async () => {
      const res = await moveClassAction(cls.id, direction);
      if (!res.ok) toast.error(res.error.message);
      router.refresh();
    });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${cls.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem disabled={first} onSelect={() => move("up")}>
            <ArrowUp /> Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={last} onSelect={() => move("down")}>
            <ArrowDown /> Move down
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" onSelect={() => setDialog("delete")}>
            <Trash2 /> Remove class
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ClassForm key={`${cls.id}-${dialog}`} open={dialog === "edit"} onOpenChange={(o) => setDialog(o ? "edit" : null)} classId={cls.id} initial={{ name: cls.name, shortName: cls.shortName, wing: cls.wing ?? "" }} />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => setDialog(o ? "delete" : null)}
        title={`Remove ${cls.name}?`}
        description="Only a class that has never had sections can be removed."
        tone="danger"
        confirmLabel="Remove"
        onConfirm={async () => {
          const res = await deleteClassAction(cls.id);
          if (res.ok) {
            toast.success(`${cls.name} removed`);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

/* --------------------------------------------------------------- sections */

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export function AddSectionsButton({ sessionId, classId, className, existing }: { sessionId: string; classId: string; className: string; existing: string[] }) {
  const router = useRouter();
  const free = LETTERS.filter((l) => !existing.includes(l));
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [custom, setCustom] = React.useState("");
  const [capacity, setCapacity] = React.useState("40");
  const [pending, start] = React.useTransition();
  const names = [...picked, ...custom.split(",").map((s) => s.trim()).filter(Boolean)];
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setPicked(free.slice(0, 1));
          setCustom("");
        }
      }}
    >
      <PopoverTrigger asChild>
        <button className="flex min-h-[92px] min-w-[120px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-sm font-medium text-muted-foreground transition hover:border-primary/50 hover:bg-primary/5 hover:text-primary">
          <Plus className="size-4" /> Section
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <p className="text-sm font-semibold">Add sections to {className}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Tap the letters you need.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {LETTERS.map((l) => {
            const exists = existing.includes(l);
            const on = picked.includes(l);
            return (
              <button
                key={l}
                disabled={exists}
                aria-pressed={on}
                onClick={() => setPicked((p) => (on ? p.filter((x) => x !== l) : [...p, l].sort()))}
                className={cn(
                  "size-9 rounded-lg border text-sm font-semibold transition",
                  on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                  exists && "cursor-default bg-muted text-muted-foreground/50 line-through",
                )}
              >
                {l}
              </button>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-[1fr_5.5rem] gap-2">
          <Field label="Other names" hint="e.g. Rose, Lily">
            <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Capacity">
            <Input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
          </Field>
        </div>
        <Button
          className="mt-3 w-full"
          loading={pending}
          disabled={!names.length}
          onClick={() =>
            start(async () => {
              const res = await createSectionsAction(sessionId, classId, names, { capacity: capacity ? Number(capacity) : null });
              if (!res.ok) return void toast.error(res.error.message);
              toast.success(`${res.data} section${res.data === 1 ? "" : "s"} added to ${className}`);
              setOpen(false);
              router.refresh();
            })
          }
        >
          Add {names.length ? names.join(", ") : "sections"}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function SectionMenu({ section, label }: { section: { id: string; name: string; room: string | null; capacity: number | null; students: number }; label: string }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "delete">(null);
  const [v, setV] = React.useState({ name: section.name, room: section.room ?? "", capacity: section.capacity ? String(section.capacity) : "" });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="-mr-1.5 -mt-1 size-7" aria-label={`Actions for ${label}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onSelect={() => {
              setV({ name: section.name, room: section.room ?? "", capacity: section.capacity ? String(section.capacity) : "" });
              setError(null);
              setDialog("edit");
            }}
          >
            <Pencil /> Edit {label}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" onSelect={() => setDialog("delete")}>
            <Trash2 /> Remove section
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={dialog === "edit"} onOpenChange={(o) => setDialog(o ? "edit" : null)}>
        <DialogContent className="max-w-sm">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await updateSectionAction(section.id, { name: v.name, room: v.room || null, capacity: v.capacity ? Number(v.capacity) : null });
                if (!res.ok) return setError(res.error.message);
                toast.success("Section updated");
                setDialog(null);
                router.refresh();
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Edit {label}</DialogTitle>
            </DialogHeader>
            <Field label="Section name" required>
              <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Room">
                <Input value={v.room} onChange={(e) => setV({ ...v, room: e.target.value })} placeholder="e.g. 204" />
              </Field>
              <Field label="Capacity">
                <Input type="number" min={1} value={v.capacity} onChange={(e) => setV({ ...v, capacity: e.target.value })} />
              </Field>
            </div>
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
        title={`Remove ${label}?`}
        description={section.students ? `${section.students} students are in ${label}. Move them to another section first.` : "Its teacher assignments are removed too."}
        tone="danger"
        confirmLabel="Remove section"
        onConfirm={async () => {
          const res = await deleteSectionAction(section.id);
          if (res.ok) {
            toast.success(`${label} removed`);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}
