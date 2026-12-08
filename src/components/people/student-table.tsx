"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, ChevronRight, Download, Phone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { moveStudentsAction } from "@/server/core/people/actions";
import { cn, prettyMobile } from "@/lib/utils";

export type StudentTableRow = {
  id: string;
  name: string;
  admissionNo: string;
  photo: string | null;
  status: "active" | "left" | "alumni";
  classLabel: string | null;
  rollNumber: number | null;
  guardian: { name: string; relation: string; mobile: string | null } | null;
  guardianCount: number;
  appActive: boolean;
};
export type SectionOption = { id: string; label: string; classId: string; className: string };

const REL: Record<string, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };

export function StudentTable({
  rows,
  sections,
  canManage,
  exportHref,
  today,
}: {
  rows: StudentTableRow[];
  sections: SectionOption[];
  canManage: boolean;
  exportHref: string;
  today: string;
}) {
  // Selection belongs to the rows on screen: a new page or filter starts empty.
  const [sel, setSel] = React.useState<{ rows: StudentTableRow[]; ids: Set<string> }>({ rows, ids: new Set() });
  const selected = sel.rows === rows ? sel.ids : new Set<string>();
  const setSelected = (next: Set<string> | ((s: Set<string>) => Set<string>)) =>
    setSel((s) => ({ rows, ids: typeof next === "function" ? next(s.rows === rows ? s.ids : new Set()) : next }));
  const [moveOpen, setMoveOpen] = React.useState(false);
  const all = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const some = selected.size > 0 && !all;
  const selectable = canManage && rows.some((r) => r.status === "active");

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <>
      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        <div className="relative w-full overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40">
              <tr>
                {selectable && (
                  <th className="w-10 pl-5">
                    <Checkbox
                      aria-label="Select all on this page"
                      checked={all ? true : some ? "indeterminate" : false}
                      onCheckedChange={() => setSelected(all ? new Set() : new Set(rows.filter((r) => r.status === "active").map((r) => r.id)))}
                    />
                  </th>
                )}
                {["Student", "Class", "Parent", "App", ""].map((h, i) => (
                  <th key={i} className={cn("h-10 whitespace-nowrap px-4 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground", !selectable && i === 0 && "pl-5", i === 3 && "hidden md:table-cell", i === 2 && "hidden sm:table-cell")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const on = selected.has(r.id);
                return (
                  <tr key={r.id} className={cn("group border-b transition-colors last:border-0 hover:bg-muted/40", on && "bg-primary/5 hover:bg-primary/5")}>
                    {selectable && (
                      <td className="pl-5">
                        {r.status === "active" && <Checkbox aria-label={`Select ${r.name}`} checked={on} onCheckedChange={() => toggle(r.id)} />}
                      </td>
                    )}
                    <td className={cn("px-4 py-2.5", !selectable && "pl-5")}>
                      <Link href={`/admin/students/${r.id}`} className="flex items-center gap-3">
                        <Avatar name={r.name} src={r.photo} size={36} />
                        <div className="min-w-0">
                          <p className="truncate font-medium group-hover:text-primary">{r.name}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">{r.admissionNo}</p>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      {r.classLabel ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 items-center rounded-md bg-primary/10 px-2 text-xs font-semibold text-primary">{r.classLabel}</span>
                          {r.rollNumber != null && <span className="text-xs text-muted-foreground tabular-nums">Roll {r.rollNumber}</span>}
                        </div>
                      ) : r.status === "active" ? (
                        <Badge tone="warning">Not in a class</Badge>
                      ) : (
                        <Badge tone="neutral">{r.status === "left" ? "Left" : "Alumni"}</Badge>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 sm:table-cell">
                      {r.guardian ? (
                        <div className="min-w-0">
                          <p className="truncate">
                            {r.guardian.name} <span className="text-xs text-muted-foreground">· {REL[r.guardian.relation]}</span>
                          </p>
                          {r.guardian.mobile ? (
                            <a href={`tel:${r.guardian.mobile}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums hover:text-primary">
                              <Phone className="size-3" /> {prettyMobile(r.guardian.mobile)}
                            </a>
                          ) : (
                            <p className="text-xs text-muted-foreground">{r.guardianCount > 1 ? `+${r.guardianCount - 1} more` : ""}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-warning">No parent added</span>
                      )}
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell">
                      {r.guardian ? (
                        <span className={cn("inline-flex items-center gap-1.5 text-xs", r.appActive ? "text-success" : "text-muted-foreground")}>
                          <span className={cn("size-1.5 rounded-full", r.appActive ? "bg-success" : "bg-muted-foreground/40")} />
                          {r.appActive ? "Using app" : "Not yet"}
                        </span>
                      ) : null}
                    </td>
                    <td className="w-10 pr-4">
                      <Link href={`/admin/students/${r.id}`} aria-label={`Open ${r.name}`} className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
                        <ChevronRight className="size-4" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div
        className={cn(
          "fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[calc(100%-2rem)] max-w-xl items-center gap-2 rounded-2xl border bg-popover/95 p-2 pl-4 shadow-lifted backdrop-blur-xl transition-all lg:left-64",
          selected.size ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0",
        )}
        role="toolbar"
        aria-label="Bulk actions"
      >
        <p className="flex-1 text-sm font-medium">
          {selected.size} selected
        </p>
        <Button size="sm" variant="outline" asChild>
          <a href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}ids=${[...selected].join(",")}`}>
            <Download /> Export
          </a>
        </Button>
        <Button size="sm" onClick={() => setMoveOpen(true)}>
          <ArrowRightLeft /> Move to section
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
          <X />
        </Button>
      </div>

      <MoveDialog open={moveOpen} onOpenChange={setMoveOpen} studentIds={[...selected]} names={rows.filter((r) => selected.has(r.id)).map((r) => r.name)} sections={sections} today={today} onDone={() => setSelected(new Set())} />
    </>
  );
}

export function MoveDialog({
  open,
  onOpenChange,
  studentIds,
  names,
  sections,
  today,
  currentSectionId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  studentIds: string[];
  names: string[];
  sections: SectionOption[];
  today: string;
  currentSectionId?: string | null;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [sectionId, setSectionId] = React.useState("");
  const [from, setFrom] = React.useState(today);
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const byClass = sections.reduce<Record<string, SectionOption[]>>((acc, s) => ((acc[s.className] ??= []).push(s), acc), {});
  const who = names.length === 1 ? names[0] : `${names.length} students`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{currentSectionId === null ? `Place ${who} in a class` : `Move ${who}`}</DialogTitle>
          <DialogDescription>
            {currentSectionId === null
              ? "Choose the section for this year."
              : "Attendance and marks before the date stay with the old section; from the date, the student appears in the new one."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Section">
            <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">Choose…</option>
              {Object.entries(byClass).map(([cls, list]) => (
                <optgroup key={cls} label={cls}>
                  {list.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.id === currentSectionId}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        </div>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!sectionId}
            onClick={() =>
              start(async () => {
                const res = await moveStudentsAction(studentIds, sectionId, from);
                if (!res.ok) return void setError(res.error.message);
                toast.success(`${who} ${names.length === 1 ? "is" : "are"} now in ${sections.find((s) => s.id === sectionId)?.label}`);
                onOpenChange(false);
                onDone?.();
                router.refresh();
              })
            }
          >
            {currentSectionId === null ? "Place" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Class + section filter that lives in the URL. */
export function ClassFilter({ sections, classId, sectionId, base }: { sections: SectionOption[]; classId: string; sectionId: string; base: string }) {
  const router = useRouter();
  const classes = [...new Map(sections.map((s) => [s.className, s])).keys()];
  const value = sectionId ? `s:${sectionId}` : classId ? `c:${classId}` : "";
  const classIdOf = (name: string) => sections.find((s) => s.className === name)?.classId ?? "";
  return (
    <Select
      aria-label="Filter by class"
      className="h-10 w-full sm:w-44"
      value={value}
      onChange={(e) => {
        const url = new URL(base, "http://x");
        url.searchParams.delete("class");
        url.searchParams.delete("section");
        url.searchParams.delete("page");
        const v = e.target.value;
        if (v.startsWith("s:")) url.searchParams.set("section", v.slice(2));
        if (v.startsWith("c:")) url.searchParams.set("class", v.slice(2));
        router.replace(`${url.pathname}${url.search}`, { scroll: false });
      }}
    >
      <option value="">All classes</option>
      {classes.map((cls) => (
        <optgroup key={cls} label={cls}>
          <option value={`c:${classIdOf(cls)}`}>All of {cls}</option>
          {sections
            .filter((s) => s.className === cls)
            .map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                {s.label}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
