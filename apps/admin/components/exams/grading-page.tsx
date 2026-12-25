"use client";
import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Plus, Trash2 } from "lucide-react";
import { GradingScaleBody, SCALE_TEMPLATES, gradeFor, scaleProblem, type GradingScaleView, type ScaleTemplate } from "@erp/contracts";
import { Badge, Button, Card, Field, Input, PageHeader, Skeleton, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";

export function GradingPage() {
  return (
    <RequirePermission permission={["exams.manage", "marks.publish", "marks.verify", "marks.enter"]}>
      <Grading />
    </RequirePermission>
  );
}

type Row = { min: string; grade: string; remark: string };
const toRows = (bands: readonly { min: number; grade: string; remark?: string | null }[]): Row[] =>
  [...bands].sort((a, b) => b.min - a.min).map((b) => ({ min: String(b.min), grade: b.grade, remark: b.remark ?? "" }));

/** Ten soft colours from the best grade to the lowest, for the bar. */
const SHADES = ["#059669", "#10b981", "#34d399", "#0ea5e9", "#38bdf8", "#6366f1", "#a78bfa", "#f59e0b", "#fb923c", "#ef4444"];
/** The best grade green, the lowest red, the rest spread between. */
const shade = (fromTop: number, count: number) => SHADES[count > 1 ? Math.round((fromTop / (count - 1)) * (SHADES.length - 1)) : 0];

function Grading() {
  const { can } = useSession();
  const { data, error, reload, setData } = useApi<GradingScaleView>("/grading");
  const [name, setName] = React.useState("");
  const [rows, setRows] = React.useState<Row[]>([]);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [trial, setTrial] = React.useState("72");
  const manage = can("exams.manage");

  const [loaded, setLoaded] = React.useState<GradingScaleView | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    setName(data.name);
    setRows(toRows(data.bands));
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div>
        <Skeleton className="mb-6 h-12 w-72" />
        <Skeleton className="h-96" />
      </div>
    );

  const bands = rows.map((r) => ({ min: r.min.trim() === "" ? NaN : Number(r.min), grade: r.grade.trim(), remark: r.remark.trim() || null }));
  const problem = scaleProblem(bands);
  const sorted = problem ? [] : [...bands].sort((a, b) => b.min - a.min);
  const dirty = name !== data.name || JSON.stringify(rows) !== JSON.stringify(toRows(data.bands));
  const tried = trial.trim() === "" ? null : gradeFor(sorted, Number(trial));

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const startFrom = (k: ScaleTemplate) => {
    setName(SCALE_TEMPLATES[k].name);
    setRows(toRows(SCALE_TEMPLATES[k].bands));
    setErrors({});
  };
  const undo = () => {
    setName(data.name);
    setRows(toRows(data.bands));
    setErrors({});
  };
  const save = async () => {
    const c = check(GradingScaleBody, { name, bands });
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      const saved = await api.put<GradingScaleView>("/grading", { name, bands });
      setData(saved);
      setErrors({});
      toast.success(`${saved.name} saved`);
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow={
          <Link href="/exams" className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> Exams &amp; marks
          </Link>
        }
        title="Grading scale"
        description="The grade each percentage gets, on results, report cards and in the families' app. A paper's grade and the overall grade both come from it."
        actions={
          manage && (
            <>
              <Button variant="outline" onClick={undo} disabled={!dirty || busy}>
                Undo changes
              </Button>
              <Button onClick={save} loading={busy} disabled={!dirty}>
                Save scale
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          {!data.custom && (
            <Note>The school uses the {data.name} until it saves its own. Start from a board&apos;s scale below, or change the grades as you like.</Note>
          )}
          <Card className="space-y-5 p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field label="Name" error={errors.name}>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={!manage} />
              </Field>
              {manage && (
                <div className="flex flex-wrap gap-1.5">
                  <span className="w-full text-xs text-muted-foreground sm:w-auto sm:self-center">Start from</span>
                  {(Object.keys(SCALE_TEMPLATES) as ScaleTemplate[]).map((k) => (
                    <Button key={k} type="button" size="sm" variant="outline" onClick={() => startFrom(k)}>
                      {k === "cbse" ? "CBSE" : k === "icse" ? "ICSE" : "State board"}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border">
              <div className="grid grid-cols-[6.5rem_7rem_minmax(0,1fr)_2.5rem] gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                <span>From</span>
                <span>Grade</span>
                <span>Remark</span>
                <span aria-hidden />
              </div>
              <ul className="divide-y">
                {rows.map((r, i) => {
                  // the grade just above this one starts where this one ends
                  const next = [...sorted].reverse().find((b) => b.min > Number(r.min));
                  return (
                    <li key={i} className="grid grid-cols-[6.5rem_7rem_minmax(0,1fr)_2.5rem] items-center gap-2 px-3 py-2">
                      <div className="relative">
                        <Input
                          value={r.min}
                          onChange={(e) => set(i, { min: e.target.value.replace(/[^\d.]/g, "").slice(0, 5) })}
                          inputMode="decimal"
                          className="h-9 pr-7 tabular-nums"
                          aria-label={`Grade ${r.grade || i + 1} starts at`}
                          disabled={!manage}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                      </div>
                      <Input
                        value={r.grade}
                        onChange={(e) => set(i, { grade: e.target.value })}
                        maxLength={20}
                        className="h-9 font-semibold"
                        aria-label="Grade"
                        disabled={!manage}
                      />
                      <div className="min-w-0">
                        <Input
                          value={r.remark}
                          onChange={(e) => set(i, { remark: e.target.value })}
                          maxLength={60}
                          placeholder="Very good"
                          className="h-9"
                          aria-label="Remark"
                          disabled={!manage}
                        />
                        {!problem && (
                          <p className="mt-0.5 pl-1 text-[11px] text-muted-foreground">
                            {r.min}% {next ? `to just under ${next.min}%` : "and above"}
                          </p>
                        )}
                      </div>
                      {manage && (
                        <button
                          type="button"
                          onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                          className="grid size-8 place-items-center rounded-md text-muted-foreground transition hover:bg-danger-soft hover:text-danger"
                          aria-label={`Remove ${r.grade || "this grade"}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {manage && rows.length < 15 && (
                <button
                  type="button"
                  onClick={() => setRows((rs) => [...rs, { min: "", grade: "", remark: "" }])}
                  className="flex w-full items-center gap-2 border-t px-3 py-2.5 text-sm font-medium text-primary-ink transition hover:bg-muted/40"
                >
                  <Plus className="size-4" /> Add a grade
                </button>
              )}
            </div>
            {(problem || errors.bands || errors._) && <p className="text-sm text-danger">{problem ?? errors.bands ?? errors._}</p>}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4 sm:p-5">
            <p className="text-sm font-medium">From 0 to 100%</p>
            {sorted.length ? (
              <>
                <div className="mt-3 flex h-8 overflow-hidden rounded-lg">
                  {[...sorted].reverse().map((b, i, all) => {
                    const top = all[i + 1]?.min ?? 100;
                    return (
                      <div
                        key={b.grade}
                        className="grid place-items-center text-[10px] font-semibold text-white"
                        style={{ width: `${Math.max(0, top - b.min)}%`, background: shade(all.length - 1 - i, all.length) }}
                        title={`${b.grade}: ${b.min}% and up`}
                      >
                        {top - b.min >= 6 ? b.grade : ""}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                  <span>0%</span>
                  <span>50%</span>
                  <span>100%</span>
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Fix the scale to see it here.</p>
            )}
          </Card>
          <Card className="p-4 sm:p-5">
            <Field label="Try a percentage">
              <Input value={trial} onChange={(e) => setTrial(e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} inputMode="decimal" className="w-24" />
            </Field>
            <div className="mt-3 flex items-center gap-3">
              {tried ? (
                <>
                  <Badge tone="primary" className="px-3 py-1 text-base">
                    {tried.grade}
                  </Badge>
                  <span className="text-sm text-muted-foreground">{tried.remark ?? ""}</span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">–</span>
              )}
            </div>
          </Card>
          <p className="px-1 text-xs text-muted-foreground">
            Grades follow the scale as soon as it is saved, results already out included. Report cards already made keep their grades until they are made again.
          </p>
        </aside>
      </div>
    </div>
  );
}
