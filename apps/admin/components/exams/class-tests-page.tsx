"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, ClipboardPen, NotebookPen, Pencil, Plus, Search, Send, Settings2, Trash2, Trophy } from "lucide-react";
import {
  ClassTestBody,
  ClassTestPatch,
  TEST_NAMES,
  TEST_RESULTS,
  TEST_RESULTS_INFO,
  type ClassTestList,
  type ClassTestView,
  type TestFilter,
  type TestResults,
  type TestSettings,
  type TestTargets,
} from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { SHEET, addDays, dayMonth, marks, relativeDayOf, shortDay, weekday } from "./shared";

export function ClassTestsPage() {
  return (
    <RequirePermission permission={["tests.manage", "marks.enter", "marks.verify", "marks.publish", "exams.manage"]}>
      <ClassTests />
    </RequirePermission>
  );
}

const TABS: [TestFilter, string][] = [
  ["upcoming", "Coming up"],
  ["marks", "Waiting for marks"],
  ["published", "Marks out"],
  ["all", "All"],
];

function ClassTests() {
  const { can, me } = useSession();
  const setsTests = can("tests.manage");
  const everyone = me?.permissions["tests.manage"] === "all";
  const [status, setStatus] = React.useState<TestFilter>("upcoming");
  const [sectionId, setSectionId] = React.useState("");
  const [q, setQ] = React.useState("");
  const search = React.useDeferredValue(q.trim());
  const [limit, setLimit] = React.useState(50);
  const list = useApi<ClassTestList>("/tests", { status, sectionId: sectionId || undefined, q: search || undefined, limit });
  const targets = useApi<TestTargets>(setsTests ? "/tests/targets" : null);
  const [editing, setEditing] = React.useState<ClassTestView | "new" | null>(null);
  const [removing, setRemoving] = React.useState<ClassTestView | null>(null);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const data = list.data;
  const pick = (s: TestFilter) => {
    setStatus(s);
    setLimit(50);
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Exams"
        title="Class tests"
        description={
          everyone
            ? "Tests teachers set for their own sections and subjects between exams. Families see each one coming up, and its marks once they go out."
            : "The tests of the sections and subjects you teach. Families see each one coming up, and their child's marks once they go out."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {data?.canSetting && (
              <Button variant="outline" onClick={() => setSettingsOpen(true)}>
                <Settings2 /> Who sends marks
              </Button>
            )}
            {data?.canCreate && (
              <Button onClick={() => setEditing("new")} disabled={!targets.data?.sections.length}>
                <Plus /> New test
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {!data ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)
        ) : (
          <>
            <StatCard
              label="Coming up"
              value={data.counts.upcoming}
              icon={CalendarClock}
              tone="primary"
              hint="Families see these in the app and on their child's calendar."
            />
            <StatCard
              label="Waiting for marks"
              value={data.counts.marks}
              icon={ClipboardPen}
              tone={data.counts.marks ? "warning" : "success"}
              hint={data.counts.marks ? "Written, but the marks aren't out yet." : "Every test written so far has its marks out."}
            />
            <StatCard
              label="Marks go to families"
              value={<span className="block text-base leading-snug">{resultsLine(data.results)}</span>}
              icon={Send}
              tone="info"
              hint={TEST_RESULTS_INFO[data.results].hint}
            />
          </>
        )}
      </div>

      <div className="mb-4 mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex max-w-full self-start overflow-x-auto rounded-xl bg-muted p-1" role="radiogroup" aria-label="Which tests">
          {TABS.map(([k, label]) => {
            const n = k === "all" ? null : data?.counts[k];
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={status === k}
                onClick={() => pick(k)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-muted-foreground transition",
                  status === k && "bg-card text-foreground shadow-soft",
                )}
              >
                {label}
                {n != null && n > 0 && <span className="tabular-nums text-xs text-muted-foreground">{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {(targets.data?.sections.length ?? 0) > 1 && (
            <Select
              value={sectionId}
              onChange={(e) => {
                setSectionId(e.target.value);
                setLimit(50);
              }}
              aria-label="Section"
              className="sm:w-40"
            >
              <option value="">Every section</option>
              {targets.data!.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Test or subject" aria-label="Search tests" className="pl-9" />
          </div>
        </div>
      </div>

      {list.error && !data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !data ? (
        <ListSkeleton rows={4} />
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={status === "published" ? Trophy : NotebookPen}
            title={search || sectionId ? "No tests match" : EMPTY[status].title}
            description={search || sectionId ? "Try another name, or every section." : EMPTY[status].text}
            action={
              data.canCreate &&
              !search &&
              status !== "published" &&
              status !== "marks" && (
                <Button variant="outline" onClick={() => setEditing("new")} disabled={!targets.data?.sections.length}>
                  <Plus /> New test
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden transition-opacity", list.loading && "opacity-60")}>
          <ul className="divide-y">
            {data.items.map((t) => (
              <Row key={t.id} t={t} today={data.today} onEdit={() => setEditing(t)} onRemove={() => setRemoving(t)} />
            ))}
          </ul>
          {data.nextCursor && (
            <button
              type="button"
              onClick={() => setLimit((l) => Math.min(200, l + 50))}
              disabled={limit >= 200}
              className="w-full border-t px-4 py-2.5 text-sm font-medium text-primary-ink hover:bg-muted/40 disabled:text-muted-foreground"
            >
              {limit >= 200 ? "Showing the first 200. Search or pick a section to find others." : "Show more"}
            </button>
          )}
        </Card>
      )}

      {editing && targets.data && (
        <TestDialog
          test={editing === "new" ? null : editing}
          targets={targets.data}
          onClose={() => setEditing(null)}
          onSaved={(t, isNew) => {
            if (isNew) pick(t.date > targets.data!.today ? "upcoming" : "marks");
            list.reload();
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={removing ? `Remove ${removing.name}?` : "Remove the test?"}
        description={
          removing && (
            <>
              {removing.section.label} {removing.subject.name}, {shortDay(removing.date)}. It goes from families&apos; apps and the calendar.
              {removing.date >= (data?.today ?? "") ? " Families who were told about it aren't told again." : ""}
            </>
          )
        }
        confirmLabel="Remove test"
        onConfirm={async () => {
          await api.delete(`/tests/${removing!.id}`);
          toast.success(`${removing!.name} removed`);
          list.reload();
        }}
      />
      {settingsOpen && data && (
        <SettingsDialog
          results={data.results}
          onClose={() => setSettingsOpen(false)}
          onSaved={(s) => {
            list.setData((d) => d && { ...d, results: s.results });
            list.reload();
          }}
        />
      )}
    </div>
  );
}

const EMPTY: Record<TestFilter, { title: string; text: string }> = {
  upcoming: { title: "No tests coming up", text: "Set a test for a section and subject: families are told at once and see it on their child's calendar." },
  marks: { title: "No marks waiting", text: "Every test written so far has its marks out to families." },
  published: { title: "No marks out yet", text: "A test's marks show here once they go to families." },
  all: { title: "No class tests this year", text: "Teachers set tests for the sections and subjects they teach, from here or from the app." },
};

/** "When the teacher submits", in a sentence's middle. */
function resultsLine(r: TestResults) {
  return r === "teacher" ? "When the teacher submits" : r === "checked" ? "When the marks are checked" : "When the office publishes";
}

function Row({ t, today, onEdit, onRemove }: { t: ClassTestView; today: string; onEdit: () => void; onRemove: () => void }) {
  const upcoming = t.date > today && t.sheet.status !== "published";
  const out = t.sheet.status === "published";
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <DateTile date={t.date} today={today} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{t.name}</span>
            <Badge tone="outline">
              {t.section.label} · {t.subject.name}
            </Badge>
          </div>
          {t.syllabus && <p className="mt-1 line-clamp-1 text-sm text-foreground/75">{t.syllabus}</p>}
          <p className="mt-1 text-xs text-muted-foreground">
            Out of {marks(t.maxMarks)}
            {t.passMarks != null ? `, pass ${marks(t.passMarks)}` : ""}
            {t.setBy ? ` · set by ${t.setBy}` : ""}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <div className="min-w-[9.5rem] text-sm sm:text-right">
          {out ? (
            <>
              <Badge tone="success" dot>
                Marks out
              </Badge>
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                Average {marks(t.sheet.average)} · highest {marks(t.sheet.highest)}
              </p>
            </>
          ) : upcoming ? (
            <>
              <Badge tone="primary" dot>
                {relativeDayOf(t.date, today) === "Tomorrow" ? "Tomorrow" : `In ${pluralize(daysUntil(today, t.date), "day")}`}
              </Badge>
              <p className="mt-1 text-xs text-muted-foreground">Marks from {relativeDayOf(t.date, today) === "Tomorrow" ? "tomorrow" : shortDay(t.date)}</p>
            </>
          ) : (
            <>
              <Badge tone={t.sheet.status === "open" ? "warning" : SHEET[t.sheet.status].tone} dot>
                {t.sheet.status === "open" ? "Marks to enter" : SHEET[t.sheet.status].label}
              </Badge>
              <div className="mt-1.5 flex items-center gap-2 sm:justify-end">
                <span className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${t.sheet.strength ? (t.sheet.entered / t.sheet.strength) * 100 : 0}%` }}
                  />
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {t.sheet.entered} of {t.sheet.strength}
                </span>
              </div>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {t.can.edit && (
            <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Change ${t.name}, ${t.section.label} ${t.subject.name}`}>
              <Pencil />
            </Button>
          )}
          {t.can.remove && (
            <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${t.name}, ${t.section.label} ${t.subject.name}`}>
              <Trash2 />
            </Button>
          )}
          <Button asChild variant={upcoming ? "ghost" : "outline"} size="sm">
            <Link href={`/exams/sheets/${t.sheet.id}`} aria-label={`Marks for ${t.name}, ${t.section.label} ${t.subject.name}`}>
              Marks <ArrowRight />
            </Link>
          </Button>
        </div>
      </div>
    </li>
  );
}

const daysUntil = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function DateTile({ date, today }: { date: string; today: string }) {
  const isToday = date === today;
  return (
    <div
      className={cn(
        "grid w-12 shrink-0 place-items-center rounded-xl border py-1.5 text-center leading-tight",
        isToday ? "border-primary-ink bg-primary/10 text-primary-ink" : "bg-muted/40",
      )}
      aria-hidden
    >
      <span className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">{isToday ? "Today" : weekday(date)}</span>
      <span className="text-lg font-semibold tabular-nums">{Number(date.slice(8, 10))}</span>
      <span className="text-[0.65rem] text-muted-foreground">{dayMonth(date).replace(/^\d+\s*/, "")}</span>
    </div>
  );
}

/* ------------------------------------------------------------ set / change */

function TestDialog({
  test,
  targets,
  onClose,
  onSaved,
}: {
  test: ClassTestView | null;
  targets: TestTargets;
  onClose: () => void;
  onSaved: (t: ClassTestView, isNew: boolean) => void;
}) {
  const first = targets.sections[0];
  const [sectionId, setSectionId] = React.useState(test?.section.id ?? first?.id ?? "");
  const section = targets.sections.find((s) => s.id === sectionId);
  const [subjectId, setSubjectId] = React.useState(test?.subject.id ?? (first?.subjects.length === 1 ? first.subjects[0]!.id : ""));
  const [name, setName] = React.useState(test?.name ?? "");
  // a new test starts on the section's next school day
  const [date, setDate] = React.useState(test?.date ?? first?.days.find((d) => d > targets.today) ?? addDays(targets.today, 1));
  const [max, setMax] = React.useState(test ? String(test.maxMarks) : "20");
  const [pass, setPass] = React.useState(test?.passMarks != null ? String(test.passMarks) : "");
  const [syllabus, setSyllabus] = React.useState(test?.syllabus ?? "");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const out = test?.sheet.status === "published";
  const marksIn = (test?.sheet.entered ?? 0) > 0;
  const num = (s: string) => (s.trim() === "" ? null : Number(s));

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const fields = { name, date, maxMarks: num(max) ?? 0, passMarks: num(pass), syllabus };
    const c = test ? check(ClassTestPatch, fields) : check(ClassTestBody, { ...fields, sectionId, subjectId });
    if (!c.ok) return setErrors(c.errors);
    setErrors({});
    setBusy(true);
    try {
      const saved = test ? await api.patch<ClassTestView>(`/tests/${test.id}`, c.data) : await api.post<ClassTestView>("/tests", c.data);
      toast.success(
        test
          ? `${saved.name} saved`
          : saved.date > targets.today
            ? `${saved.name} set: ${saved.section.label} families are told`
            : `${saved.name} set: enter its marks next`,
      );
      onSaved(saved, !test);
      onClose();
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={save} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{test ? `Change ${test.name}` : "New class test"}</DialogTitle>
            <DialogDescription>
              {test
                ? `${test.section.label} ${test.subject.name}. ${out ? "Its marks are out, so only the name and what it covers can change." : "Families are told if it moves to another day still to come."}`
                : "Families of the section are told in the app and see it on their child's calendar. Its marks are entered like an exam's."}
            </DialogDescription>
          </DialogHeader>
          {!test && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Section" error={errors.sectionId} required>
                <Select
                  value={sectionId}
                  onChange={(e) => {
                    const s = targets.sections.find((x) => x.id === e.target.value);
                    setSectionId(e.target.value);
                    setSubjectId(s && s.subjects.length === 1 ? s.subjects[0]!.id : s?.subjects.some((x) => x.id === subjectId) ? subjectId : "");
                  }}
                >
                  {targets.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Subject" error={errors.subjectId} required>
                <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {section?.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <Field label="Name" error={errors.name} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Unit test 1" maxLength={60} autoFocus={!!test} />
          </Field>
          {!test && !name && (
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {TEST_NAMES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setName(s)}
                  className="rounded-full border px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:border-primary-ink/40 hover:text-primary-ink"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Day" error={errors.date} required hint={marksIn && !out ? "Marks are in: not a day still to come." : undefined}>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={out} max={marksIn ? targets.today : undefined} />
            </Field>
            <Field label="Out of" error={errors.maxMarks} required>
              <Input value={max} onChange={(e) => setMax(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" disabled={out} />
            </Field>
            <Field label="Pass mark" error={errors.passMarks} hint="Optional">
              <Input value={pass} onChange={(e) => setPass(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" disabled={out} placeholder="None" />
            </Field>
          </div>
          <Field label="What it covers" error={errors.syllabus} hint="Families see this with the test, so they can help at home.">
            <Textarea
              value={syllabus}
              onChange={(e) => setSyllabus(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Chapter 4: Fractions, exercises 4.1 to 4.3"
            />
          </Field>
          {date && !out && section && date >= targets.today && date <= (section.days.at(-1) ?? "") && !section.days.includes(date) ? (
            <Note tone="warning">
              {shortDay(date)} isn&apos;t a school day for {section.label}: it is a holiday or a day off. Pick another day unless the class is coming in.
            </Note>
          ) : (
            date &&
            !out && (
              <p className="text-xs text-muted-foreground">
                {date > targets.today
                  ? `${relativeDayOf(date, targets.today)}. Marks can be entered from that day.`
                  : date === targets.today
                    ? "Today: marks can be entered straight away."
                    : `${shortDay(date)}, already written: marks can be entered straight away. Families aren't told it's coming.`}
              </p>
            )
          )}
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              {test ? "Save" : "Set test"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------- settings */

function SettingsDialog({ results, onClose, onSaved }: { results: TestResults; onClose: () => void; onSaved: (s: TestSettings) => void }) {
  const [value, setValue] = React.useState<TestResults>(results);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const s = await api.put<TestSettings>("/tests/settings", { results: value });
      onSaved(s);
      toast.success("Saved: " + TEST_RESULTS_INFO[s.results].hint.charAt(0).toLowerCase() + TEST_RESULTS_INFO[s.results].hint.slice(1));
      onClose();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Who sends a test&apos;s marks to families</DialogTitle>
          <DialogDescription>For every class test from now on. Exam results still go out class by class when the principal publishes them.</DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-2" role="radiogroup" aria-label="Who sends a test's marks">
          {TEST_RESULTS.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={value === r}
              onClick={() => setValue(r)}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition hover:border-primary-ink/40",
                value === r && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                  value === r ? "border-primary-ink" : "border-muted-foreground/40",
                )}
                aria-hidden
              >
                {value === r && <span className="size-2 rounded-full bg-primary" />}
              </span>
              <span className="text-sm">
                <span className="font-medium">{TEST_RESULTS_INFO[r].label}</span>
                <span className="block text-muted-foreground">{TEST_RESULTS_INFO[r].hint}</span>
              </span>
            </button>
          ))}
        </div>
        {problem && <Note tone="danger">{problem}</Note>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()} disabled={value === results}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
