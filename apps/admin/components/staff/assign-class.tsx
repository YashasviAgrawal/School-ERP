"use client";
import * as React from "react";
import { Check, UserRoundCog } from "lucide-react";
import type { Structure } from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Skeleton, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { ErrorState } from "../page-state";

// Assigning a class to a teacher from the teacher's side (docs/simple-panel.md,
// Teachers): pick a section, then what they do there: class teacher and/or
// subjects. Each choice says who has it now, so taking it over is never a surprise.

const CLASS_TEACHER = "class_teacher";

export function AssignClassDialog({
  open,
  onOpenChange,
  teacher,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  teacher: { membershipId: string; name: string };
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        {/* mounts with the dialog, so each opening starts afresh */}
        <AssignForm teacher={teacher} onSaved={onSaved} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AssignForm({ teacher, onSaved, onClose }: { teacher: { membershipId: string; name: string }; onSaved: () => void; onClose: () => void }) {
  const structure = useApi<Structure>("/academics/structure");
  const [sectionId, setSectionId] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const first = teacher.name.split(" ")[0];

  const classes = (structure.data?.classes ?? []).filter((k) => k.sections.length > 0);
  const klass = classes.find((k) => k.sections.some((x) => x.id === sectionId));
  const section = klass?.sections.find((x) => x.id === sectionId);
  const label = klass && section ? `${klass.name.replace(/^Class\s+/i, "")} ${section.name}` : "";

  /** who holds a choice in the chosen section now */
  const holder = (choice: string) => (choice === CLASS_TEACHER ? section?.classTeacher : section?.subjectTeachers[choice]) ?? null;
  const theirs = (choice: string) => holder(choice)?.membershipId === teacher.membershipId;
  const nameOf = (choice: string) => (choice === CLASS_TEACHER ? "class teacher" : (klass?.subjects.find((x) => x.subjectId === choice)?.name ?? "subject"));

  const choose = (id: string) => {
    setSectionId(id);
    setPicked(new Set());
  };
  const toggle = (choice: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(choice)) next.delete(choice);
      else next.add(choice);
      return next;
    });

  const save = async () => {
    if (!section || !klass || picked.size === 0) return;
    setBusy(true);
    const done: string[] = [];
    try {
      for (const choice of picked) {
        if (choice === CLASS_TEACHER) await api.put(`/academics/sections/${section.id}/class-teacher`, { membershipId: teacher.membershipId });
        else await api.put(`/academics/sections/${section.id}/subjects/${choice}/teacher`, { membershipId: teacher.membershipId });
        done.push(nameOf(choice));
      }
      toast.success(doneSentence(first, label, done));
      onSaved();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      if (done.length) onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Assign a class to {teacher.name}</DialogTitle>
        <DialogDescription>Pick the section, then what {first} does there. You can pick more than one subject.</DialogDescription>
      </DialogHeader>

      {structure.error && !structure.data ? (
        <ErrorState error={structure.error} onRetry={structure.reload} />
      ) : !structure.data ? (
        <Skeleton className="h-48" />
      ) : classes.length === 0 ? (
        <p className="rounded-2xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
          No classes this year yet. Set them up under Classes and class teachers first.
        </p>
      ) : (
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">1. Section</legend>
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              {classes.map((k) => (
                <div key={k.id} className="flex flex-wrap items-center gap-1.5">
                  <span className="w-20 shrink-0 truncate text-xs text-muted-foreground">{k.name}</span>
                  {k.sections.map((x) => {
                    const on = x.id === sectionId;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => choose(x.id)}
                        className={cn(
                          "min-w-11 rounded-full border px-3 py-1 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          on ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card hover:bg-muted",
                        )}
                        aria-label={`${k.name} ${x.name}`}
                      >
                        {x.name}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </fieldset>

          {section && klass && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">
                2. What {first} does in {label}
              </legend>
              <ul className="grid gap-2 sm:grid-cols-2">
                {[{ id: CLASS_TEACHER, name: "Class teacher" }, ...klass.subjects.map((x) => ({ id: x.subjectId, name: x.name }))].map((o) => {
                  const now = holder(o.id);
                  const mine = theirs(o.id);
                  const on = picked.has(o.id);
                  return (
                    <li key={o.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={mine || on}
                        disabled={mine || busy}
                        onClick={() => toggle(o.id)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                          on ? "border-primary-ink/40 bg-primary/20" : mine ? "border-transparent bg-muted/60" : "border-border/70 bg-card hover:bg-muted/60",
                        )}
                      >
                        <span
                          className={cn(
                            "grid size-5 shrink-0 place-items-center rounded-md border",
                            on || mine ? "border-primary-ink bg-primary-ink text-white" : "border-border bg-card",
                          )}
                        >
                          {(on || mine) && <Check className="size-3.5" />}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            {o.id === CLASS_TEACHER && <UserRoundCog className="size-3.5" />}
                            {o.name}
                          </span>
                          <span className={cn("block truncate text-xs", now && !mine && on ? "text-warning" : "text-muted-foreground")}>
                            {mine ? `Already ${first}'s` : now ? (on ? `Takes over from ${now.name}` : `Now ${now.name}`) : "No one yet"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {klass.subjects.length === 0 && <p className="mt-2 text-xs text-muted-foreground">{klass.name} has no subjects yet; add them under Subjects.</p>}
            </fieldset>
          )}
        </div>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy || picked.size === 0}>
          {busy ? "Saving…" : picked.size === 1 ? `Assign ${nameOf([...picked][0]!)}` : picked.size > 1 ? `Assign all ${picked.size}` : "Assign"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** "Neha now teaches Art and English in 8 A", "Neha is now class teacher of 8 A and teaches Art". */
function doneSentence(first: string, label: string, done: string[]): string {
  const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
  const subjects = done.filter((d) => d !== "class teacher");
  if (subjects.length === done.length) return `${first} now teaches ${and(subjects)} in ${label}`;
  return subjects.length ? `${first} is now class teacher of ${label} and teaches ${and(subjects)}` : `${first} is now class teacher of ${label}`;
}
