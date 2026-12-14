"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Clock, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { publishExamResultsAction } from "@/server/modules/assessments/actions";
import { cn } from "@/lib/utils";

type Section = { sectionId: string; label: string; papers: number; published: boolean; ready: boolean; waiting: string[] };

/** Pick the classes whose papers are all in, and publish them together. */
export function PublishResults({ examId, name, sections, verifyStep, canPublish }: { examId: string; name: string; sections: Section[]; verifyStep: boolean; canPublish: boolean }) {
  const router = useRouter();
  const ready = sections.filter((s) => s.ready);
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(ready.map((s) => s.sectionId)));
  const [open, setOpen] = React.useState(false);
  const chosen = ready.filter((s) => picked.has(s.sectionId));
  const waiting = sections.filter((s) => !s.ready && !s.published);
  const out = sections.filter((s) => s.published);

  return (
    <div className="rounded-xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Publish results</h2>
          <p className="text-sm text-muted-foreground">
            A class is ready when every paper is submitted{verifyStep ? " and checked" : ""}. Parents are notified and can download the report card.
          </p>
        </div>
        {canPublish && (
          <Button onClick={() => setOpen(true)} disabled={!chosen.length}>
            <Send /> Publish {chosen.length ? `${chosen.length} ${chosen.length === 1 ? "class" : "classes"}` : ""}
          </Button>
        )}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Column title="Ready" count={ready.length} tone="success">
          {ready.map((s) => {
            const on = picked.has(s.sectionId);
            return (
              <label key={s.sectionId} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition", on ? "border-success/50 bg-success-soft/50" : "bg-card hover:bg-muted")}>
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--success)]"
                  checked={on}
                  disabled={!canPublish}
                  onChange={() =>
                    setPicked((cur) => {
                      const n = new Set(cur);
                      if (on) n.delete(s.sectionId);
                      else n.add(s.sectionId);
                      return n;
                    })
                  }
                />
                <span className="font-medium">Class {s.label}</span>
                <span className="ml-auto text-xs text-muted-foreground">{s.papers} papers</span>
              </label>
            );
          })}
        </Column>
        <Column title="Waiting" count={waiting.length} tone="warning">
          {waiting.map((s) => (
            <div key={s.sectionId} className="rounded-lg border px-3 py-2 text-sm">
              <p className="font-medium">Class {s.label}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.waiting.join(", ")}</p>
            </div>
          ))}
        </Column>
        <Column title="Published" count={out.length} tone="info">
          <div className="flex flex-wrap gap-1.5">
            {out.map((s) => (
              <span key={s.sectionId} className="inline-flex items-center gap-1 rounded-full border bg-success-soft/40 px-2.5 py-1 text-xs font-medium">
                <CheckCircle2 className="size-3.5 text-success" />
                {s.label}
              </span>
            ))}
          </div>
        </Column>
      </div>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Publish ${name} results?`}
        description="Parents of these classes get a notification and can see the marks and download the report card. After this, a mark can only be changed with a reason, and the change is logged."
        confirmLabel={`Publish ${chosen.length} ${chosen.length === 1 ? "class" : "classes"}`}
        icon={<Send />}
        onConfirm={async () => {
          const res = await publishExamResultsAction(examId, chosen.map((s) => s.sectionId));
          if (res.ok) {
            toast.success(`Results published for ${res.data.sections.join(", ")}`, {
              description: res.data.remaining.length ? `Still to come: ${res.data.remaining.join(", ")}` : "Every class's results are out.",
            });
            router.refresh();
          }
          return res;
        }}
      >
        <div className="rounded-xl bg-muted/50 p-3 text-sm">
          <p className="font-medium">{chosen.map((s) => s.label).join(", ")}</p>
          <p className="text-muted-foreground">{chosen.reduce((a, s) => a + s.papers, 0)} marks sheets</p>
          {waiting.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Not included, still waiting: {waiting.map((s) => s.label).join(", ")}</p>}
        </div>
      </ConfirmDialog>
    </div>
  );
}

function Column({ title, count, tone, children }: { title: string; count: number; tone: "success" | "warning" | "info"; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <span className={cn("size-2 rounded-full", tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : "bg-info")} />
        {title} <span className="font-normal">{count}</span>
      </p>
      <div className="space-y-1.5">{count ? children : <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="size-3.5" /> None</p>}</div>
    </div>
  );
}
