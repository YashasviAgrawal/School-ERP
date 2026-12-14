"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { saveScaleAction } from "@/server/modules/assessments/actions";
import { scaleProblems, sortBands, type GradeBand } from "@/lib/grades";

type Row = { key: number; min: string; grade: string; remark: string };
const toRows = (bands: GradeBand[]) => sortBands(bands).map((b, i) => ({ key: i, min: String(b.min), grade: b.grade, remark: b.remark ?? "" }));

/** The school's grading scale: the % each grade starts at, highest first. */
export function GradingEditor({ name, bands, custom, defaultName, canEdit }: { name: string; bands: GradeBand[]; custom: boolean; defaultName: string; canEdit: boolean }) {
  const router = useRouter();
  const [title, setTitle] = React.useState(name);
  const [rows, setRows] = React.useState<Row[]>(() => toRows(bands));
  const [nextKey, setNextKey] = React.useState(bands.length);
  const [pending, start] = React.useTransition();
  const [resetOpen, setResetOpen] = React.useState(false);
  const parsed = rows.map((r) => ({ min: Number(r.min), grade: r.grade, remark: r.remark || null }));
  const problem = rows.some((x) => x.min.trim() === "" || Number.isNaN(Number(x.min))) ? "Give every grade the percentage it starts at." : scaleProblems(parsed);
  const sorted = sortBands(parsed.filter((b) => b.grade.trim() && !Number.isNaN(b.min)));
  const set = (key: number, patch: Partial<Row>) => setRows((cur) => cur.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="rounded-xl border bg-card p-5 shadow-soft">
        <Field label="Scale name">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={60} className="max-w-sm" />
        </Field>
        <div className="mt-5 grid grid-cols-[6rem_8rem_1fr_2.25rem] gap-2 px-1 text-xs font-medium text-muted-foreground">
          <span>From %</span>
          <span>Grade</span>
          <span>Remark on the report card</span>
          <span />
        </div>
        <ul className="mt-1.5 space-y-2">
          {rows.map((row) => (
            <li key={row.key} className="grid grid-cols-[6rem_8rem_1fr_2.25rem] items-center gap-2">
              <Input inputMode="decimal" value={row.min} onChange={(e) => set(row.key, { min: e.target.value })} disabled={!canEdit} aria-label="Starts at %" className="tabular-nums" />
              <Input value={row.grade} onChange={(e) => set(row.key, { grade: e.target.value })} disabled={!canEdit} aria-label="Grade" maxLength={16} className="font-semibold" />
              <Input value={row.remark} onChange={(e) => set(row.key, { remark: e.target.value })} disabled={!canEdit} aria-label="Remark" maxLength={40} placeholder="Optional" />
              {canEdit && (
                <Button variant="ghost" size="icon-sm" onClick={() => setRows((cur) => cur.filter((x) => x.key !== row.key))} aria-label={`Remove ${row.grade || "row"}`} disabled={rows.length <= 1}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setRows((cur) => [...cur, { key: nextKey, min: "", grade: "", remark: "" }]);
                setNextKey((k) => k + 1);
              }}
            >
              <Plus /> Add a grade
            </Button>
            {problem && <p className="mt-4 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{problem}</p>}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              {custom ? (
                <Button variant="ghost" onClick={() => setResetOpen(true)}>
                  <RotateCcw /> Back to {defaultName}
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Using the report-card format&apos;s standard scale.</span>
              )}
              <Button
                loading={pending}
                disabled={!!problem}
                onClick={() =>
                  start(async () => {
                    const res = await saveScaleAction({ name: title, bands: parsed });
                    if (!res.ok) return void toast.error(res.error.message);
                    toast.success("Grading scale saved", { description: "Report cards and results use it from now on." });
                    setRows(toRows(res.data.bands));
                    router.refresh();
                  })
                }
              >
                Save scale
              </Button>
            </div>
          </>
        )}
      </div>

      <aside className="h-fit rounded-xl border bg-card p-5 shadow-soft">
        <h2 className="text-sm font-semibold">How it reads</h2>
        <p className="mb-3 text-xs text-muted-foreground">Overall % → grade</p>
        <ul className="divide-y text-sm">
          {sorted.map((b, i) => {
            const top = i === 0 ? 100 : sorted[i - 1].min - (Number.isInteger(sorted[i - 1].min) ? 1 : 0.1);
            return (
              <li key={`${b.grade}-${i}`} className="flex items-center justify-between gap-2 py-2">
                <span className="tabular-nums text-muted-foreground">
                  {b.min}–{Math.max(b.min, top)}%
                </span>
                <span className="text-right">
                  <span className="font-semibold">{b.grade}</span>
                  {b.remark && <span className="block text-xs text-muted-foreground">{b.remark}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </aside>

      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title={`Go back to the ${defaultName}?`}
        description="Your own grades are removed. Published report cards are worked out again with the standard scale the next time they're opened."
        confirmLabel="Reset scale"
        onConfirm={async () => {
          const res = await saveScaleAction(null);
          if (res.ok) {
            toast.success("Scale reset");
            setTitle(res.data.name);
            setRows(toRows(res.data.bands));
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}
