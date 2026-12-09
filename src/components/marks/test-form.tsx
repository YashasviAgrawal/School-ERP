"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { createTestAction, deleteTestAction, updateTestAction } from "@/server/modules/assessments/actions";
import { cn } from "@/lib/utils";

export type TestChoice = { id: string; label: string; subjects: { id: string; name: string; color: string }[] };
type Surface = "teacher" | "admin";
export type TestValue = {
  id: string;
  sectionId: string;
  subjectId: string;
  title: string;
  date: string;
  maxMarks: number;
  passingMarks: number | null;
  syllabus: string | null;
  sectionLabel: string;
  subject: string;
  color: string;
};

const TITLES = ["Unit Test", "Class Test", "Surprise Test", "Oral Test"];
const MAXES = ["10", "20", "25", "40", "50"];

/** Set a class test: class, subject, name, date and marks. Used on the teacher app and the admin panel. */
export function TestForm({
  choices: given,
  surface,
  today,
  test,
  defaults,
  onDone,
}: {
  choices: TestChoice[];
  surface: Surface;
  today: string;
  test?: TestValue;
  defaults?: { sectionId?: string; subjectId?: string };
  onDone: (id: string) => void;
}) {
  // editing keeps the test's own class and subject, even if they're not in the list
  const choices = test && !given.some((c) => c.id === test.sectionId) ? [{ id: test.sectionId, label: test.sectionLabel, subjects: [{ id: test.subjectId, name: test.subject, color: test.color }] }, ...given] : given;
  const first = choices.find((c) => c.id === (test?.sectionId ?? defaults?.sectionId)) ?? choices[0];
  const [v, setV] = React.useState({
    sectionId: first?.id ?? "",
    subjectId: test?.subjectId ?? defaults?.subjectId ?? (first?.subjects.length === 1 ? first.subjects[0].id : ""),
    title: test?.title ?? "",
    date: test?.date ?? today,
    maxMarks: test ? String(test.maxMarks) : "20",
    passingMarks: test?.passingMarks != null ? String(test.passingMarks) : "",
    syllabus: test?.syllabus ?? "",
  });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const section = choices.find((c) => c.id === v.sectionId);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const input = { ...v, passingMarks: v.passingMarks === "" ? null : v.passingMarks, syllabus: v.syllabus || null };
      const res = test ? await updateTestAction(test.id, input, surface) : await createTestAction(input, surface);
      if (!res.ok) return setError(res.error.message);
      toast.success(test ? "Test updated" : "Test added", { description: test ? undefined : "It's on the class calendar. Enter marks once it's done." });
      onDone(test ? test.id : (res.data as { id: string }).id);
    });
  };

  if (!choices.length) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">You aren&apos;t assigned a subject in any class this session.</p>;

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Class" required>
          <Select
            value={v.sectionId}
            disabled={!!test}
            onChange={(e) => {
              const c = choices.find((x) => x.id === e.target.value);
              setV({ ...v, sectionId: e.target.value, subjectId: c?.subjects.find((s) => s.id === v.subjectId)?.id ?? (c?.subjects.length === 1 ? c.subjects[0].id : "") });
            }}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                Class {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date" required hint={test ? undefined : "Plan ahead, or record one held in the last 60 days"}>
          <Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} required />
        </Field>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">
          Subject <span className="text-danger">*</span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {section?.subjects.map((s) => {
            const on = v.subjectId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={!!test}
                aria-pressed={on}
                onClick={() => setV({ ...v, subjectId: s.id })}
                className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition disabled:opacity-60", on ? "border-transparent text-white shadow-soft" : "bg-card hover:bg-muted")}
                style={on ? { background: s.color } : undefined}
              >
                {on ? <Check className="size-3.5" /> : <span className="size-2.5 rounded-full" style={{ background: s.color }} />}
                {s.name}
              </button>
            );
          })}
        </div>
      </div>

      <Field label="Name" required>
        <Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="e.g. Unit Test 3" maxLength={60} required />
      </Field>
      {!test && (
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {TITLES.map((t) => (
            <button key={t} type="button" onClick={() => setV({ ...v, title: t })} className="rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
              {t}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <Field label="Out of" required>
          <Input inputMode="decimal" value={v.maxMarks} onChange={(e) => setV({ ...v, maxMarks: e.target.value })} required />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {MAXES.map((m) => (
              <button key={m} type="button" onClick={() => setV({ ...v, maxMarks: m })} className={cn("rounded-md border px-2 py-0.5 text-xs font-medium transition", v.maxMarks === m ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>
                {m}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Pass marks" hint="Optional">
          <Input inputMode="decimal" value={v.passingMarks} onChange={(e) => setV({ ...v, passingMarks: e.target.value })} placeholder="–" />
        </Field>
      </div>

      <Field label="Syllabus" hint="Optional. Parents see this with the date.">
        <Textarea value={v.syllabus} onChange={(e) => setV({ ...v, syllabus: e.target.value })} rows={2} maxLength={500} placeholder="e.g. Chapter 4: Fractions" />
      </Field>

      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" loading={pending} disabled={!v.subjectId || v.title.trim().length < 2} className="w-full sm:w-auto">
        {test ? "Save changes" : "Add test"}
      </Button>
    </form>
  );
}

/** Admin: "New test" in a dialog. */
export function NewTestButton({ choices, today }: { choices: TestChoice[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [key, setKey] = React.useState(0);
  return (
    <>
      <Button onClick={() => (setKey((k) => k + 1), setOpen(true))} disabled={!choices.length}>
        <Plus /> New test
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New class test</DialogTitle>
            <DialogDescription>Teachers usually add their own tests from the app. Use this to record one for them.</DialogDescription>
          </DialogHeader>
          <TestForm
            key={key}
            choices={choices}
            surface="admin"
            today={today}
            onDone={() => {
              setOpen(false);
              router.refresh();
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Edit or delete a test that isn't published yet. */
export function TestMenu({ test, choices, today, surface, afterDelete }: { test: TestValue; choices: TestChoice[]; today: string; surface: Surface; afterDelete?: string }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "delete">(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${test.title}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Edit test
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("delete")} className="text-danger focus:text-danger">
            <Trash2 /> Delete test
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={dialog === "edit"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit {test.title}</DialogTitle>
            <DialogDescription>The class and subject can&apos;t change. Delete the test and add a new one instead.</DialogDescription>
          </DialogHeader>
          <TestForm
            choices={choices}
            surface={surface}
            today={today}
            test={test}
            onDone={() => {
              setDialog(null);
              router.refresh();
            }}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
        tone="danger"
        title={`Delete ${test.title}?`}
        description="Any marks entered for it are deleted too, and it's taken off the calendar."
        confirmLabel="Delete test"
        onConfirm={async () => {
          const res = await deleteTestAction(test.id, surface);
          if (res.ok) {
            toast.success("Test deleted");
            if (afterDelete) router.push(afterDelete);
            else router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

/** Teacher app: the form as a page; opens the marks sheet once saved. */
export function TestFormPage(props: { choices: TestChoice[]; today: string; defaults?: { sectionId?: string; subjectId?: string }; test?: TestValue }) {
  const router = useRouter();
  return <TestForm {...props} surface="teacher" onDone={(id) => (props.test ? router.push(`/teacher/marks/${id}`) : router.replace(`/teacher/marks/${id}`))} />;
}

export function DeleteTestButton({ id, title, surface, afterDelete }: { id: string; title: string; surface: Surface; afterDelete: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="ghost" className="w-full text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setOpen(true)}>
        <Trash2 /> Delete this test
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={`Delete ${title}?`}
        description="Any marks entered for it are deleted too, and it's taken off the calendar."
        confirmLabel="Delete test"
        onConfirm={async () => {
          const res = await deleteTestAction(id, surface);
          if (res.ok) {
            toast.success("Test deleted");
            router.replace(afterDelete);
          }
          return res;
        }}
      />
    </>
  );
}
