"use client";
import * as React from "react";
import { Check, GraduationCap, Loader2, Plus, Search, UserRound, Users, X } from "lucide-react";
import { NOTICE_TO_LABEL, type NoticeAudienceInput, type NoticeOptions, type NoticeStudentList, type NoticeTo } from "@erp/contracts";
import { Checkbox, Input, cn } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";

/** A chosen student, with what the chip shows. */
export type PickedStudent = { id: string; name: string; classLabel: string | null };

/** Families: the whole school (or all a teacher's classes), classes and sections picked, or students picked. */
export type AudiencePick = "all" | "classes" | "students";

export type AudienceDraft = {
  to: NoticeTo[];
  classIds: string[];
  sectionIds: string[];
  roleIds: string[];
  pick: AudiencePick;
  students: PickedStudent[];
};

/** At most this many students on one notice, as the API allows. */
export const MAX_STUDENTS = 200;

/** What the API is sent for a draft audience: only the list the chosen way uses. */
export function audienceBody(a: AudienceDraft): NoticeAudienceInput {
  return {
    to: a.to,
    classIds: a.pick === "classes" ? a.classIds : [],
    sectionIds: a.pick === "classes" ? a.sectionIds : [],
    roleIds: a.roleIds,
    studentIds: a.pick === "students" ? a.students.map((s) => s.id) : [],
  };
}

/** Families are in the audience and the chosen way has nothing picked yet. */
export function nothingPicked(a: AudienceDraft): boolean {
  if (!a.to.some((t) => t !== "staff")) return false;
  if (a.pick === "classes") return a.classIds.length + a.sectionIds.length === 0;
  if (a.pick === "students") return a.students.length === 0;
  return false;
}

const TO_META: Record<NoticeTo, { Icon: typeof Users; hint: string }> = {
  parents: { Icon: Users, hint: "Every guardian on the app" },
  students: { Icon: GraduationCap, hint: "Students with their own sign-in" },
  staff: { Icon: UserRound, hint: "Teachers and office staff" },
};

const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

/**
 * Who a notice goes to: parents, students and staff; for families, the whole
 * school (or a teacher's own classes), the classes and sections picked, or
 * (the office) the students picked; for staff, everyone or the roles picked.
 */
export function AudiencePicker({
  options,
  value,
  onChange,
  error,
}: {
  options: NoticeOptions;
  value: AudienceDraft;
  onChange: (v: AudienceDraft) => void;
  error?: string;
}) {
  const school = options.scope === "school";
  const families = value.to.some((t) => t !== "staff");
  const set = (patch: Partial<AudienceDraft>) => onChange({ ...value, ...patch });

  const clickClass = (classId: string) => {
    const k = options.classes.find((c) => c.id === classId)!;
    const ids = k.sections.map((s) => s.id);
    if (value.classIds.includes(classId)) set({ classIds: value.classIds.filter((id) => id !== classId) });
    else set({ classIds: [...value.classIds, classId], sectionIds: value.sectionIds.filter((id) => !ids.includes(id)) });
  };

  const clickSection = (classId: string, sectionId: string) => {
    const k = options.classes.find((c) => c.id === classId)!;
    if (value.classIds.includes(classId)) {
      // the whole class was on: keep the other sections
      set({
        classIds: value.classIds.filter((id) => id !== classId),
        sectionIds: [...value.sectionIds, ...k.sections.filter((s) => s.id !== sectionId).map((s) => s.id)],
      });
      return;
    }
    const next = toggle(value.sectionIds, sectionId);
    // every section of the class on: that's the class (it also covers sections added later)
    if (school && k.sections.length > 1 && k.sections.every((s) => next.includes(s.id))) {
      set({ classIds: [...value.classIds, classId], sectionIds: next.filter((id) => !k.sections.some((s) => s.id === id)) });
    } else set({ sectionIds: next });
  };

  const picked = value.classIds.length + value.sectionIds.length;

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-[13px] font-medium">Send to</div>
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Send to">
          {options.to.map((t) => {
            const on = value.to.includes(t);
            const { Icon, hint } = TO_META[t];
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => set({ to: toggle(value.to, t) })}
                className={cn(
                  "relative flex items-center gap-3 rounded-xl border p-3 text-left transition",
                  on ? "border-primary-ink bg-primary/5 ring-4 ring-primary-ink/10" : "hover:border-foreground/20 hover:bg-muted/40",
                )}
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-lg",
                    on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{NOTICE_TO_LABEL[t]}</span>
                  <span className="block truncate text-xs text-muted-foreground">{hint}</span>
                </span>
                {on && <Check className="absolute right-2.5 top-2.5 size-3.5 text-primary-ink" />}
              </button>
            );
          })}
        </div>
        {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
      </div>

      {families && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[13px] font-medium">{!school ? "Which of your classes" : value.pick === "students" ? "Which students" : "Which classes"}</div>
            <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs" role="radiogroup" aria-label="Classes">
              {(
                [
                  { v: "all", label: school ? "Whole school" : "All my classes" },
                  { v: "classes", label: school ? "Pick classes" : "Pick sections" },
                  ...(school ? [{ v: "students", label: "Pick students" }] : []),
                ] as { v: AudiencePick; label: string }[]
              ).map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={value.pick === o.v}
                  onClick={() => set({ pick: o.v })}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium transition",
                    value.pick === o.v ? "bg-card shadow-soft" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {value.pick === "students" ? (
            <StudentPicker value={value.students} onChange={(students) => set({ students })} />
          ) : value.pick === "classes" ? (
            options.classes.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                {school ? "There are no classes this year yet." : "You aren't class teacher of, or teaching, any section this year."}
              </p>
            ) : (
              <div className="overflow-hidden rounded-xl border">
                <ul className="max-h-80 divide-y overflow-y-auto">
                  {options.classes.map((k) => {
                    const whole = value.classIds.includes(k.id);
                    return (
                      <li key={k.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                        {school ? (
                          <label className="flex w-32 shrink-0 cursor-pointer items-center gap-2 text-sm font-medium">
                            <Checkbox
                              checked={whole ? true : k.sections.some((s) => value.sectionIds.includes(s.id)) ? "indeterminate" : false}
                              onCheckedChange={() => clickClass(k.id)}
                              aria-label={`All of ${k.name}`}
                            />
                            {k.name}
                          </label>
                        ) : (
                          <span className="w-32 shrink-0 text-sm font-medium">{k.name}</span>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {k.sections.map((s) => {
                            const on = whole || value.sectionIds.includes(s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                aria-pressed={on}
                                aria-label={s.label}
                                onClick={() => clickSection(k.id, s.id)}
                                className={cn(
                                  "min-w-9 rounded-md border px-2 py-1 text-xs font-medium transition",
                                  on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-foreground/30",
                                )}
                              >
                                {s.name}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <span>{picked ? `${picked} picked` : "Nothing picked yet"}</span>
                  <span className="flex gap-3">
                    {school && (
                      <button
                        type="button"
                        className="font-medium text-primary-ink hover:underline"
                        onClick={() => set({ classIds: options.classes.map((k) => k.id), sectionIds: [] })}
                      >
                        All classes
                      </button>
                    )}
                    {picked > 0 && (
                      <button type="button" className="font-medium hover:text-foreground hover:underline" onClick={() => set({ classIds: [], sectionIds: [] })}>
                        Clear
                      </button>
                    )}
                  </span>
                </div>
              </div>
            )
          ) : (
            <p className="rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
              {school ? "Every class and section this year." : `All ${options.classes.reduce((n, k) => n + k.sections.length, 0)} of your sections.`}
            </p>
          )}
        </div>
      )}

      {value.to.includes("staff") && options.roles.length > 0 && (
        <div>
          <div className="mb-2 text-[13px] font-medium">
            Which staff <span className="font-normal text-muted-foreground">· none picked is everyone</span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Staff roles">
            {options.roles.map((r) => {
              const on = value.roleIds.includes(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ roleIds: toggle(value.roleIds, r.id) })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                    on ? "border-transparent" : "bg-card hover:border-foreground/30",
                  )}
                  style={
                    on
                      ? { backgroundColor: `color-mix(in oklch, ${r.color} 14%, transparent)`, color: `color-mix(in oklch, ${r.color} 85%, var(--foreground))` }
                      : undefined
                  }
                >
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: r.color }} />
                  {r.name}
                  {on && <Check className="size-3" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Find students by name or admission number and keep a list of the ones picked. */
function StudentPicker({ value, onChange }: { value: PickedStudent[]; onChange: (v: PickedStudent[]) => void }) {
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<{ q: string; items?: NoticeStudentList["items"]; error?: string } | null>(null);
  const typed = q.trim();
  React.useEffect(() => {
    if (!typed) return;
    let stale = false;
    const t = setTimeout(() => {
      api
        .get<NoticeStudentList>(`/notices/students?q=${encodeURIComponent(typed)}`)
        .then((r) => !stale && setFound({ q: typed, items: r.items }))
        .catch((e) => !stale && setFound({ q: typed, error: errorMessage(e) }));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [typed]);
  const picked = new Set(value.map((s) => s.id));
  const full = value.length >= MAX_STUDENTS;
  const toggle = (s: PickedStudent) => {
    if (picked.has(s.id)) onChange(value.filter((x) => x.id !== s.id));
    else if (!full) onChange([...value, { id: s.id, name: s.name, classLabel: s.classLabel }]);
  };
  const results = typed && found?.q === typed ? found : null;

  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="relative border-b">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type a student's name or admission number"
          aria-label="Find a student"
          className="h-11 rounded-none border-0 pl-9 shadow-none focus-visible:ring-0"
        />
        {typed && !results && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>

      {typed ? (
        results?.error ? (
          <p className="px-3 py-3 text-sm text-danger">{results.error}</p>
        ) : results?.items && results.items.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">No student studying this year matches &ldquo;{typed}&rdquo;.</p>
        ) : results?.items ? (
          <ul className="max-h-60 divide-y overflow-y-auto" aria-label="Students found">
            {results.items.map((s) => {
              const on = picked.has(s.id);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    disabled={!on && full}
                    onClick={() => toggle(s)}
                    className={cn("flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-muted/40 disabled:opacity-50", on && "bg-primary/5")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{s.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {s.classLabel} · {s.admissionNo}
                      </span>
                    </span>
                    {on ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-primary-ink">
                        <Check className="size-3.5" /> Added
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <Plus className="size-3.5" /> Add
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null
      ) : value.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">Their parents get the notice (and the students themselves, if you picked Students above).</p>
      ) : null}

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t px-3 py-2.5" aria-label="Students picked">
          {value.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-xs font-medium text-primary-ink">
              {s.name}
              {s.classLabel && <span className="font-normal text-muted-foreground">· {s.classLabel}</span>}
              <button
                type="button"
                onClick={() => toggle(s)}
                aria-label={`Remove ${s.name}`}
                className="rounded-full p-0.5 text-muted-foreground transition hover:bg-primary/15 hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <span>{value.length ? `${value.length} picked${full ? ` · the most one notice can go to` : ""}` : "Nothing picked yet"}</span>
        {value.length > 0 && (
          <button type="button" className="font-medium hover:text-foreground hover:underline" onClick={() => onChange([])}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
