"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, GraduationCap, LogOut, Repeat2, Save, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Avatar } from "@/components/ui/misc";
import { applyPromotionsAction } from "@/server/core/academics/actions";
import { cn } from "@/lib/utils";

type Decision = "promoted" | "detained" | "left";
type Target = { id: string; label: string; classId: string };
type Student = { studentId: string; firstName: string; lastName: string | null; admissionNo: string; photoUrl: string | null; rollNumber: number | null; decision: Decision | null; targetSectionId: string | null };
type Row = { decision: Decision | null; target: string | null };

export function PromotionSheet({
  sectionId,
  fromLabel,
  fromClassId,
  nextName,
  nextClassName,
  finalClass,
  targets,
  defaults,
  students,
  nextHref,
  nextLabel,
}: {
  sectionId: string;
  fromLabel: string;
  fromClassId: string;
  nextName: string;
  nextClassName: string | null;
  finalClass: boolean;
  targets: Target[];
  defaults: { promoted: string | null; detained: string | null };
  students: Student[];
  nextHref: string;
  nextLabel: string;
}) {
  const router = useRouter();
  const initial = React.useMemo(
    () => Object.fromEntries(students.map((s) => [s.studentId, { decision: s.decision, target: s.targetSectionId ?? (s.decision && s.decision !== "left" ? defaults[s.decision] : null) } as Row])),
    [students, defaults],
  );
  const [rows, setRows] = React.useState<Record<string, Row>>(initial);
  const [bulkTarget, setBulkTarget] = React.useState(defaults.promoted ?? "");
  const [pending, start] = React.useTransition();
  const dirty = students.some((s) => rows[s.studentId].decision !== initial[s.studentId].decision || rows[s.studentId].target !== initial[s.studentId].target);

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const promoteTargets = targets.filter((t) => t.classId !== fromClassId);
  const detainTargets = targets.filter((t) => t.classId === fromClassId);
  const set = (id: string, decision: Decision) =>
    setRows((r) => ({ ...r, [id]: { decision, target: decision === "left" || (decision === "promoted" && finalClass) ? null : r[id].decision === decision ? r[id].target : defaults[decision] } }));
  const counts = { promoted: 0, detained: 0, left: 0, undecided: 0 };
  for (const s of students) {
    const d = rows[s.studentId].decision;
    if (d) counts[d]++;
    else counts.undecided++;
  }

  const save = (thenNext: boolean) =>
    start(async () => {
      const decisions = students
        .filter((s) => rows[s.studentId].decision)
        .map((s) => ({ studentId: s.studentId, decision: rows[s.studentId].decision!, targetSectionId: rows[s.studentId].target }));
      const res = await applyPromotionsAction(sectionId, decisions);
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(`Saved decisions for ${fromLabel}`);
      if (thenNext) router.push(nextHref);
      else router.refresh();
    });

  const OPTIONS: { key: Decision; label: string; icon: typeof TrendingUp; on: string }[] = [
    { key: "promoted", label: finalClass ? "Completes school" : "Promote", icon: finalClass ? GraduationCap : TrendingUp, on: "bg-success text-white" },
    { key: "detained", label: finalClass ? "Repeat year" : "Detain", icon: Repeat2, on: "bg-warning text-white" },
    { key: "left", label: "Leaving", icon: LogOut, on: "bg-danger text-white" },
  ];

  return (
    <div className="pb-24">
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-soft">
        {finalClass ? (
          <Button variant="outline" size="sm" onClick={() => setRows(Object.fromEntries(students.map((s) => [s.studentId, { decision: "promoted" as const, target: null }])))}>
            <GraduationCap /> Everyone completes school
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={!bulkTarget}
              onClick={() => setRows(Object.fromEntries(students.map((s) => [s.studentId, rows[s.studentId].decision && rows[s.studentId].decision !== "promoted" ? rows[s.studentId] : { decision: "promoted" as const, target: bulkTarget }])))}
            >
              <TrendingUp /> Promote everyone else to
            </Button>
            <Select value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} className="h-8 w-28 text-sm" aria-label="Promote to section">
              {!promoteTargets.length && <option value="">No sections</option>}
              {promoteTargets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </Select>
          </>
        )}
        <div className="ml-auto flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full bg-success-soft px-2.5 py-1 font-medium text-success">{counts.promoted} {finalClass ? "completing" : "promoted"}</span>
          <span className="rounded-full bg-warning-soft px-2.5 py-1 font-medium text-[color-mix(in_oklch,var(--warning)_75%,black)]">{counts.detained} {finalClass ? "repeating" : "detained"}</span>
          <span className="rounded-full bg-danger-soft px-2.5 py-1 font-medium text-danger">{counts.left} leaving</span>
          {counts.undecided > 0 && <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">{counts.undecided} to decide</span>}
        </div>
      </div>

      {!finalClass && !promoteTargets.length && (
        <p className="mb-4 rounded-xl border border-warning/40 bg-warning-soft/60 px-4 py-3 text-sm">
          {nextClassName ?? "The next class"} has no sections in {nextName} yet. Copy the structure in step 2 or add sections for {nextName} first.
        </p>
      )}

      <ul className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        {students.map((s, i) => {
          const r = rows[s.studentId];
          const list = r.decision === "detained" ? detainTargets : promoteTargets;
          const name = [s.firstName, s.lastName].filter(Boolean).join(" ");
          return (
            <li key={s.studentId} className={cn("flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center", i > 0 && "border-t", !r.decision && "bg-muted/30")}>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="w-6 text-right text-sm tabular-nums text-muted-foreground">{s.rollNumber ?? "–"}</span>
                <Avatar name={name} src={s.photoUrl} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{name}</p>
                  <p className="text-xs text-muted-foreground">{s.admissionNo}</p>
                </div>
              </div>
              <div role="radiogroup" aria-label={`Decision for ${name}`} className="inline-flex rounded-xl border bg-muted/40 p-0.5">
                {OPTIONS.map((o) => (
                  <button
                    key={o.key}
                    role="radio"
                    aria-checked={r.decision === o.key}
                    onClick={() => set(s.studentId, o.key)}
                    className={cn("inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition", r.decision === o.key ? o.on : "text-muted-foreground hover:text-foreground")}
                  >
                    <o.icon className="size-3.5" /> {o.label}
                  </button>
                ))}
              </div>
              <div className="flex w-36 items-center gap-1.5 sm:justify-end">
                {r.decision && r.decision !== "left" && !(r.decision === "promoted" && finalClass) ? (
                  <>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <Select
                      value={r.target ?? ""}
                      onChange={(e) => setRows((x) => ({ ...x, [s.studentId]: { ...x[s.studentId], target: e.target.value } }))}
                      className="h-8 text-sm"
                      aria-label={`Section in ${nextName} for ${name}`}
                    >
                      {!list.length && <option value="">No section</option>}
                      {list.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">{r.decision === "left" ? "TC / leaving" : r.decision === "promoted" ? "Becomes alumni" : ""}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className={cn("fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur-xl transition lg:left-64", dirty || counts.undecided === 0 ? "translate-y-0" : "translate-y-full")}>
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3">
          <p className="flex-1 text-sm text-muted-foreground">{dirty ? `Unsaved decisions for ${fromLabel}` : `All decisions saved for ${fromLabel}`}</p>
          {dirty && (
            <Button variant="outline" loading={pending} onClick={() => save(false)}>
              <Save /> Save
            </Button>
          )}
          <Button loading={pending} onClick={() => (dirty ? save(true) : router.push(nextHref))}>
            {dirty ? `Save & ${nextLabel.charAt(0).toLowerCase()}${nextLabel.slice(1)}` : nextLabel} <ArrowRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
