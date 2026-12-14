"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, MoreHorizontal, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { deleteExamAction, publishDateSheetAction, saveExamAction } from "@/server/modules/assessments/actions";
import { cn } from "@/lib/utils";

type ClassOption = { id: string; name: string };
type ExamValue = { id: string; name: string; classIds: string[]; weight: number };

const PRESETS = ["Periodic Test 1", "Half-yearly", "Periodic Test 2", "Annual"];

/** Create or edit an exam: its name, the classes it covers, and its weight on the report card. */
export function ExamDialog({
  open,
  onOpenChange,
  sessionId,
  classes,
  exam,
  taken = [],
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sessionId: string;
  classes: ClassOption[];
  exam?: ExamValue;
  taken?: string[];
}) {
  const router = useRouter();
  const [v, setV] = React.useState({ name: exam?.name ?? "", weight: String(exam?.weight ?? 0), classIds: new Set(exam?.classIds ?? classes.map((c) => c.id)) });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const free = PRESETS.filter((p) => !taken.some((t) => t.toLowerCase() === p.toLowerCase()));
  const all = v.classIds.size === classes.length;
  const toggle = (id: string) =>
    setV((cur) => {
      const n = new Set(cur.classIds);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return { ...cur, classIds: n };
    });

  return (
    <Dialog open={open} onOpenChange={(o) => (onOpenChange(o), setError(null))}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{exam ? `Edit ${exam.name}` : "New exam"}</DialogTitle>
          <DialogDescription>Next you&apos;ll set the date sheet: a paper for each subject, with its date, time and marks.</DialogDescription>
        </DialogHeader>
        <Field label="Name" required>
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Half-yearly" autoFocus maxLength={40} />
        </Field>
        {!exam && free.length > 0 && (
          <div className="-mt-2 flex flex-wrap gap-1.5">
            {free.map((p) => (
              <button key={p} type="button" onClick={() => setV({ ...v, name: p })} className="rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
                {p}
              </button>
            ))}
          </div>
        )}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium">Classes</p>
            <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setV({ ...v, classIds: new Set(all ? [] : classes.map((c) => c.id)) })}>
              {all ? "Clear" : "Select all"}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {classes.map((c) => {
              const on = v.classIds.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(c.id)}
                  className={cn("inline-flex h-8 items-center gap-1 rounded-full border px-3 text-sm font-medium transition", on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}
                >
                  {on && <Check className="size-3.5" />}
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
        <Field label="Weight on the final report card" hint="Percent of the year's result. Leave 0 on every exam to count them equally.">
          <div className="flex items-center gap-2">
            <Input type="number" min={0} max={100} value={v.weight} onChange={(e) => setV({ ...v, weight: e.target.value })} className="w-24" />
            <span className="text-sm text-muted-foreground">%</span>
          </div>
        </Field>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={v.name.trim().length < 2 || !v.classIds.size}
            onClick={() =>
              start(async () => {
                const res = await saveExamAction({ id: exam?.id, sessionId, name: v.name, classIds: [...v.classIds], weight: Number(v.weight) || 0 });
                if (!res.ok) return setError(res.error.message);
                toast.success(exam ? "Exam updated" : `${v.name.trim()} created`, { description: exam ? undefined : "Now add the date sheet." });
                onOpenChange(false);
                if (!exam) router.push(`/admin/exams/${res.data.id}`);
                else router.refresh();
              })
            }
          >
            {exam ? "Save" : "Create exam"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NewExamButton(props: { sessionId: string; classes: ClassOption[]; taken: string[] }) {
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState(0);
  return (
    <>
      <Button onClick={() => (setKey((k) => k + 1), setOpen(true))} disabled={!props.classes.length}>
        <Plus /> New exam
      </Button>
      <ExamDialog key={key} open={open} onOpenChange={setOpen} {...props} />
    </>
  );
}

export function ExamMenu({ sessionId, classes, exam, hasMarks }: { sessionId: string; classes: ClassOption[]; exam: ExamValue; hasMarks: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "delete">(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Edit name, classes and weight
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog("delete")} disabled={hasMarks} className="text-danger focus:text-danger">
            <Trash2 /> Delete exam
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === "edit" && <ExamDialog open onOpenChange={(o) => !o && setDialog(null)} sessionId={sessionId} classes={classes} exam={exam} />}
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="danger"
        title={`Delete ${exam.name}?`}
        description="Its date sheet is removed from the app and the school calendar. Nothing else changes."
        confirmLabel="Delete exam"
        onConfirm={async () => {
          const res = await deleteExamAction(exam.id);
          if (res.ok) {
            toast.success(`${exam.name} deleted`);
            router.push("/admin/exams");
          }
          return res;
        }}
      />
    </>
  );
}

export function PublishDateSheetButton({ examId, name, papers, sections }: { examId: string; name: string; papers: number; sections: number }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!papers}>
        <Send /> Publish date sheet
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Publish the ${name} date sheet?`}
        description="Parents and teachers get a notification with the dates. Each paper goes on the school calendar and opens a marks sheet for its teacher on the day."
        confirmLabel="Publish"
        icon={<Send />}
        onConfirm={async () => {
          const res = await publishDateSheetAction(examId);
          if (res.ok) {
            toast.success("Date sheet published", { description: `${res.data.papers} papers for ${res.data.sections} sections. Families are being notified.` });
            router.refresh();
          }
          return res;
        }}
      >
        <dl className="grid grid-cols-2 gap-2 rounded-xl bg-muted/50 p-3 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Papers</dt>
            <dd className="font-semibold tabular-nums">{papers}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Sections</dt>
            <dd className="font-semibold tabular-nums">{sections}</dd>
          </div>
        </dl>
      </ConfirmDialog>
    </>
  );
}

const TABS = [
  { key: "datesheet", label: "Date sheet", href: "" },
  { key: "marks", label: "Marks progress", href: "/marks" },
  { key: "results", label: "Results", href: "/results" },
] as const;

export function ExamTabs({ examId, active }: { examId: string; active: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="-mx-1 mb-6 overflow-x-auto px-1 scrollbar-none">
      <div className="inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/exams/${examId}${t.href}`}
            className={cn("inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition hover:text-foreground", active === t.key && "bg-card text-foreground shadow-soft")}
          >
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
