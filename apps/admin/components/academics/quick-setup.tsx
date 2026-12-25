"use client";
import * as React from "react";
import { Check, Plus, Sparkles } from "lucide-react";
import { STANDARD_CLASSES, STANDARD_SUBJECTS, type QuickSetupResult, type SubjectView } from "@erp/contracts";
import { Button, Card, Input, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { Note } from "../bits";

const PRESETS: { label: string; classes: readonly string[] }[] = [
  { label: "Nursery to Class 5", classes: STANDARD_CLASSES.slice(0, 8) },
  { label: "Nursery to Class 8", classes: STANDARD_CLASSES.slice(0, 11) },
  { label: "Nursery to Class 10", classes: STANDARD_CLASSES.slice(0, 13) },
  { label: "Nursery to Class 12", classes: STANDARD_CLASSES },
  { label: "Class 1 to 10", classes: STANDARD_CLASSES.slice(3, 13) },
];
const LETTERS = ["A", "B", "C", "D", "E", "F"];

/** A new school's first step: pick the classes, how many sections each has and the subjects, then make them all at once. */
export function QuickSetupCard({
  subjects: existing,
  sessionId,
  onDone,
  onAddOne,
}: {
  subjects: SubjectView[];
  /** The year the classes go into (this year when left out). */
  sessionId?: string;
  onDone: () => void;
  onAddOne: () => void;
}) {
  const [classes, setClasses] = React.useState<string[]>([...STANDARD_CLASSES.slice(0, 13)]);
  const [sections, setSections] = React.useState(2);
  const [subjects, setSubjects] = React.useState<string[]>(() =>
    existing.length
      ? []
      : ["English", "Hindi", "Mathematics", "Environmental Studies", "Science", "Social Science", "Computer Science", "Art", "Physical Education"],
  );
  const [extra, setExtra] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  // keep the school's order however the chips were clicked
  const ordered = STANDARD_CLASSES.filter((c) => classes.includes(c));
  const extraSubjects = subjects.filter((s) => !(STANDARD_SUBJECTS as readonly string[]).includes(s));

  const addSubject = () => {
    const name = extra.trim();
    if (!name) return;
    if (!subjects.some((s) => s.toLowerCase() === name.toLowerCase())) setSubjects([...subjects, name]);
    setExtra("");
  };

  const create = async () => {
    setError(null);
    if (!ordered.length) return setError("Pick at least one class.");
    setBusy(true);
    try {
      const r = await api.post<QuickSetupResult>("/academics/quick-setup", { sessionId, classes: ordered, sections: LETTERS.slice(0, sections), subjects });
      toast.success(`Added ${pluralize(r.classes, "class", "classes")}, ${pluralize(r.sections, "section")} and ${pluralize(r.subjects, "subject")}`);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <div className="relative border-b bg-gradient-to-br from-primary/10 via-transparent to-transparent px-6 py-6">
        <div className="flex items-start gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-soft">
            <Sparkles className="size-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Set up your classes in one go</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Pick the classes your school runs, how many sections each has, and the subjects. You can rename, add or remove any of them later.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-7 p-6">
        <Step n={1} title="Classes" hint={`${ordered.length} picked`}>
          <div className="mb-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => {
              const on = p.classes.length === ordered.length && p.classes.every((c) => classes.includes(c));
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setClasses([...p.classes])}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition",
                    on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:border-primary-ink/40 hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {STANDARD_CLASSES.map((c) => (
              <Chip key={c} on={classes.includes(c)} onClick={() => setClasses(toggle(classes, c))}>
                {c}
              </Chip>
            ))}
          </div>
        </Step>

        <Step n={2} title="Sections in each class" hint="Different counts per class can be set afterwards.">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Sections in each class">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={sections === n}
                  onClick={() => setSections(n)}
                  className={cn(
                    "size-9 rounded-lg text-sm font-semibold transition",
                    sections === n ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <span className="text-sm text-muted-foreground">Sections {LETTERS.slice(0, sections).join(", ")} in each class</span>
          </div>
        </Step>

        <Step
          n={3}
          title="Subjects"
          hint={existing.length ? `You already have ${pluralize(existing.length, "subject")}; pick any to add.` : `${subjects.length} picked`}
        >
          <div className="flex flex-wrap gap-2">
            {[...STANDARD_SUBJECTS, ...extraSubjects].map((s) => {
              const have = existing.some((e) => e.name.toLowerCase() === s.toLowerCase());
              return (
                <Chip key={s} on={have || subjects.includes(s)} disabled={have} onClick={() => setSubjects(toggle(subjects, s))}>
                  {s}
                </Chip>
              );
            })}
          </div>
          <div className="mt-3 flex max-w-sm gap-2">
            <Input
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSubject();
                }
              }}
              placeholder="Another subject, e.g. Moral Science"
              aria-label="Another subject"
              maxLength={60}
            />
            <Button variant="outline" onClick={addSubject} disabled={!extra.trim()}>
              <Plus /> Add
            </Button>
          </div>
        </Step>

        {error && <Note tone="danger">{error}</Note>}

        <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            <span className="font-semibold">{pluralize(ordered.length, "class", "classes")}</span> with{" "}
            <span className="font-semibold">{pluralize(ordered.length * sections, "section")}</span>
            {subjects.length > 0 && (
              <>
                {" "}
                and <span className="font-semibold">{pluralize(subjects.length, "subject")}</span>, each taught in every class
              </>
            )}
            .
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onAddOne}>
              Add one class instead
            </Button>
            <Button onClick={() => void create()} loading={busy}>
              <Check /> Create classes
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline gap-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-ink">{n}</span>
        <h3 className="font-semibold">{title}</h3>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <div className="pl-9">{children}</div>
    </section>
  );
}

function Chip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition disabled:cursor-default",
        on ? "border-primary-ink/40 bg-primary/10 font-medium text-primary-ink" : "bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
      )}
    >
      {on ? <Check className="size-3.5" /> : <Plus className="size-3.5 opacity-60" />}
      {children}
    </button>
  );
}
