"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Info, PartyPopper, RefreshCw, Upload, Users, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/misc";
import {
  commitStaffImportAction,
  commitStudentImportAction,
  previewStaffImportAction,
  previewStudentImportAction,
  recheckStaffImportAction,
  recheckStudentImportAction,
} from "@/server/core/people/actions";
import { cn } from "@/lib/utils";

type Issue = { field?: string; message: string };
type Row = { line: number; values: Record<string, string>; errors: Issue[]; warnings: Issue[]; notes: string[]; parsed: unknown };
type Summary = { total: number; ready: number; withErrors: number; withWarnings: number; siblings: number };
type Preview = { rows: Row[]; summary: Summary; unknown: string[]; fields: string[]; fileName: string };

const LABELS: Record<string, string> = {
  admissionNo: "Adm. no.",
  firstName: "First name",
  lastName: "Last name",
  fullName: "Name",
  gender: "Gender",
  dateOfBirth: "Date of birth",
  className: "Class",
  section: "Section",
  classSection: "Class",
  rollNumber: "Roll",
  bloodGroup: "Blood",
  fatherName: "Father",
  fatherMobile: "Father mobile",
  motherName: "Mother",
  motherMobile: "Mother mobile",
  guardianName: "Guardian",
  guardianMobile: "Guardian mobile",
  address: "Address",
  city: "City",
  state: "State",
  pincode: "PIN",
  admissionDate: "Admitted",
  name: "Name",
  mobile: "Mobile",
  email: "Email",
  employeeNo: "Emp. no.",
  designation: "Designation",
  department: "Department",
  qualifications: "Qualifications",
  joiningDate: "Joined",
  role: "Role",
};
const ORDER = Object.keys(LABELS);
const SHOW_MAX = 150;

export function ImportWizard({
  kind,
  sessions,
  defaultSessionId,
  templateHref,
  doneHref,
}: {
  kind: "students" | "staff";
  sessions?: { id: string; name: string; status: string }[];
  defaultSessionId?: string;
  templateHref: string;
  doneHref: string;
}) {
  const [sessionId, setSessionId] = React.useState(defaultSessionId ?? "");
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [edits, setEdits] = React.useState<Record<number, Record<string, string>>>({});
  const [filter, setFilter] = React.useState<"all" | "problems">("all");
  const [notify, setNotify] = React.useState(true);
  const [result, setResult] = React.useState<Record<string, number> | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const noun = kind === "students" ? "student" : "staff member";
  const nouns = kind === "students" ? "students" : "staff members";
  const dirty = Object.keys(edits).length > 0;

  const upload = (file: File) =>
    start(async () => {
      setError(null);
      const form = new FormData();
      form.set("file", file);
      if (sessionId) form.set("sessionId", sessionId);
      const res = kind === "students" ? await previewStudentImportAction(form) : await previewStaffImportAction(form);
      if (!res.ok) return void setError(res.error.message);
      setEdits({});
      setPreview(res.data as Preview);
      setFilter((res.data as Preview).summary.withErrors ? "problems" : "all");
    });

  const rawRows = () => preview!.rows.map((r) => ({ line: r.line, values: { ...r.values, ...(edits[r.line] ?? {}) } }));

  const recheck = () =>
    start(async () => {
      const res = kind === "students" ? await recheckStudentImportAction(sessionId, rawRows()) : await recheckStaffImportAction(rawRows());
      if (!res.ok) return void toast.error(res.error.message);
      setPreview((p) => (p ? { ...p, ...(res.data as { rows: Row[]; summary: Summary }) } : p));
      setEdits({});
      if (!(res.data as { summary: Summary }).summary.withErrors) {
        toast.success("Everything looks good");
        setFilter("all");
      }
    });

  const commit = () =>
    start(async () => {
      const skip = preview!.summary.withErrors > 0;
      const res =
        kind === "students"
          ? await commitStudentImportAction(sessionId, rawRows(), { notifyParents: notify, skipErrors: skip })
          : await commitStaffImportAction(rawRows(), { notify, skipErrors: skip });
      if (!res.ok) return void toast.error(res.error.message);
      setResult(res.data as Record<string, number>);
    });

  /* -------------------------------------------------------------- result */
  if (result)
    return (
      <div className="mx-auto max-w-xl rounded-3xl border bg-card p-8 text-center shadow-soft">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success-soft text-success">
          <PartyPopper className="size-7" />
        </div>
        <h2 className="mt-4 text-xl font-semibold">
          {result.imported} {result.imported === 1 ? noun : nouns} imported
        </h2>
        <div className="mt-5 grid grid-cols-3 gap-3 text-left">
          {(kind === "students"
            ? [
                { label: "Students", value: result.imported },
                { label: "Parent logins", value: result.parentLogins, hint: `${result.parentsCreated} new` },
                { label: "Sections", value: result.sections },
              ]
            : [
                { label: "Staff", value: result.imported },
                { label: "Already on VPS", value: result.existingAccounts },
                { label: "Skipped", value: result.skipped },
              ]
          ).map((s) => (
            <div key={s.label} className="rounded-xl border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{s.value}</p>
              {"hint" in s && s.hint && <p className="text-xs text-muted-foreground">{s.hint}</p>}
            </div>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          {kind === "students"
            ? notify
              ? "New parents get an SMS telling them how to sign in. Brothers and sisters share one parent login."
              : "No messages were sent. Parents can sign in with their mobile number whenever you're ready."
            : notify
              ? "Everyone gets an SMS with how to sign in to the Teacher app."
              : "No messages were sent."}
          {result.skipped > 0 && kind === "students" && ` ${result.skipped} row${result.skipped === 1 ? " was" : "s were"} skipped.`}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setResult(null);
              setPreview(null);
            }}
          >
            Import another file
          </Button>
          <Button asChild>
            <Link href={doneHref}>View {kind === "students" ? "students" : "staff"}</Link>
          </Button>
        </div>
      </div>
    );

  /* -------------------------------------------------------------- upload */
  if (!preview)
    return (
      <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
        <ol className="grid content-start gap-3">
          {[
            {
              title: "Download the template",
              text: kind === "students" ? "It already has your classes and sections as drop-downs." : "It already has your roles as a drop-down.",
              action: (
                <Button variant="outline" size="sm" asChild className="mt-3">
                  <a href={sessionId && kind === "students" ? `${templateHref}?session=${sessionId}` : templateHref}>
                    <Download /> Excel template
                  </a>
                </Button>
              ),
            },
            {
              title: kind === "students" ? "One row per student" : "One row per person",
              text:
                kind === "students"
                  ? "Name, class and section are enough. Add parents' mobile numbers so they can sign in — brothers and sisters with the same number share one login."
                  : "Name and mobile number are enough. They sign in to the Teacher app with that number.",
            },
            { title: "Upload and check", text: "Every row is checked before anything is saved. Fix mistakes right on the screen." },
          ].map((s, i) => (
            <li key={s.title} className="flex gap-3 rounded-2xl border bg-card p-4 shadow-soft">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{i + 1}</span>
              <div>
                <p className="font-medium">{s.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{s.text}</p>
                {s.action}
              </div>
            </li>
          ))}
        </ol>

        <div className="grid content-start gap-4">
          {sessions && sessions.length > 1 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 shadow-soft">
              <p className="text-sm">Place students in</p>
              <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)} className="h-9 w-44">
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.status === "current" ? "(current)" : "(next year)"}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) upload(f);
            }}
            disabled={pending}
            className={cn(
              "flex min-h-64 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed bg-card/60 p-8 text-center transition",
              dragging ? "border-primary bg-primary/5" : "hover:border-primary/50 hover:bg-card",
            )}
          >
            <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">{pending ? <RefreshCw className="size-6 animate-spin" /> : <Upload className="size-6" />}</div>
            <div>
              <p className="font-semibold">{pending ? "Checking every row…" : "Drop your Excel file here"}</p>
              <p className="mt-1 text-sm text-muted-foreground">or click to choose · .xlsx or .csv · up to 2,000 rows</p>
            </div>
          </button>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = "";
            }}
          />
          {error && (
            <p className="flex items-start gap-2 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
              <XCircle className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
        </div>
      </div>
    );

  /* ------------------------------------------------------------- preview */
  const { summary } = preview;
  const fields = ORDER.filter((f) => preview.fields.includes(f));
  const visible = preview.rows.filter((r) => filter === "all" || r.errors.length || edits[r.line]);
  const shown = visible.slice(0, SHOW_MAX);
  const val = (r: Row, f: string) => edits[r.line]?.[f] ?? r.values[f] ?? "";
  const setVal = (line: number, f: string, v: string) => setEdits((e) => ({ ...e, [line]: { ...(e[line] ?? {}), [f]: v } }));

  return (
    <div className="pb-28">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
          <ArrowLeft /> Another file
        </Button>
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <FileSpreadsheet className="size-4" /> {preview.fileName} · {summary.total} rows
        </span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: CheckCircle2, label: "Ready to import", value: summary.ready, tone: "text-success bg-success-soft" },
          { icon: XCircle, label: "Need fixing", value: summary.withErrors, tone: "text-danger bg-danger-soft" },
          { icon: AlertTriangle, label: "Imported with a note", value: summary.withWarnings, tone: "text-[color-mix(in_oklch,var(--warning)_75%,black)] bg-warning-soft" },
          ...(kind === "students" ? [{ icon: Users, label: "Siblings found", value: summary.siblings, tone: "text-info bg-info-soft" }] : []),
        ].map((c) => (
          <div key={c.label} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-soft">
            <div className={cn("flex size-10 items-center justify-center rounded-xl", c.tone)}>
              <c.icon className="size-5" />
            </div>
            <div>
              <p className="text-2xl font-semibold leading-none tabular-nums">{c.value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{c.label}</p>
            </div>
          </div>
        ))}
      </div>

      {preview.unknown.length > 0 && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" /> Not imported (we don’t recognise these columns): {preview.unknown.join(", ")}
        </p>
      )}

      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm">
          {(["problems", "all"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn("rounded-md px-3 py-1.5 font-medium transition", filter === f ? "bg-card shadow-soft" : "text-muted-foreground hover:text-foreground")}
            >
              {f === "all" ? `All rows (${summary.total})` : `Need fixing (${summary.withErrors})`}
            </button>
          ))}
        </div>
        {dirty && (
          <Button size="sm" variant="soft" loading={pending} onClick={recheck}>
            <RefreshCw /> Check my changes
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        <div className="max-h-[60vh] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur">
              <tr>
                <th className="sticky left-0 z-10 w-14 min-w-14 border-b bg-muted px-3 py-2 text-left text-xs font-medium text-muted-foreground">Row</th>
                <th className="sticky left-14 z-10 w-72 min-w-72 border-b border-r bg-muted px-3 py-2 text-left text-xs font-medium text-muted-foreground">Check</th>
                {fields.map((f) => (
                  <th key={f} className="whitespace-nowrap border-b px-2 py-2 text-left text-xs font-medium text-muted-foreground">
                    {LABELS[f]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const bad = new Map(r.errors.filter((e) => e.field).map((e) => [e.field!, e.message]));
                const warn = new Map(r.warnings.filter((e) => e.field).map((e) => [e.field!, e.message]));
                const pinned = r.errors.length ? "bg-[color-mix(in_oklch,var(--danger-soft)_25%,var(--card))]" : "bg-card";
                return (
                  <tr key={r.line} className={cn(r.errors.length ? "bg-danger-soft/25" : "")}>
                    <td className={cn("sticky left-0 z-[1] w-14 min-w-14 border-b px-3 py-2.5 align-top text-xs text-muted-foreground tabular-nums", pinned)}>{r.line}</td>
                    <td className={cn("sticky left-14 z-[1] w-72 min-w-72 border-b border-r px-3 py-1.5 align-top", pinned)}>
                      <div className="grid gap-0.5 text-xs">
                        {r.errors.map((e, i) => (
                          <p key={`e${i}`} className="flex items-start gap-1.5 text-danger">
                            <XCircle className="mt-px size-3.5 shrink-0" /> {e.message}
                          </p>
                        ))}
                        {r.warnings.map((e, i) => (
                          <p key={`w${i}`} className="flex items-start gap-1.5 text-[color-mix(in_oklch,var(--warning)_75%,black)] dark:text-warning">
                            <AlertTriangle className="mt-px size-3.5 shrink-0" /> {e.message}
                          </p>
                        ))}
                        {r.notes.map((n, i) => (
                          <p key={`n${i}`} className="flex items-start gap-1.5 text-info">
                            <Users className="mt-px size-3.5 shrink-0" /> {n}
                          </p>
                        ))}
                        {!r.errors.length && !r.warnings.length && !r.notes.length && (
                          <p className="flex items-center gap-1.5 text-success">
                            <CheckCircle2 className="size-3.5" /> Ready
                          </p>
                        )}
                      </div>
                    </td>
                    {fields.map((f) => {
                      const msg = bad.get(f) ?? warn.get(f);
                      const cell = (
                        <input
                          value={val(r, f)}
                          onChange={(e) => setVal(r.line, f, e.target.value)}
                          aria-label={`${LABELS[f]}, row ${r.line}`}
                          aria-invalid={bad.has(f)}
                          className={cn(
                            "h-8 w-full min-w-24 rounded-md border border-transparent bg-transparent px-2 outline-none transition hover:border-input focus:border-primary focus:bg-card",
                            bad.has(f) && "border-danger/60 bg-card",
                            !bad.has(f) && warn.has(f) && "border-warning/60",
                            edits[r.line]?.[f] !== undefined && "border-primary/50 bg-primary/5",
                          )}
                        />
                      );
                      return (
                        <td key={f} className="border-b px-1 py-1">
                          {msg ? <Tooltip content={msg}>{cell}</Tooltip> : cell}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={fields.length + 2} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    Nothing to fix — every row is ready.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {visible.length > SHOW_MAX && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Showing the first {SHOW_MAX} of {visible.length} rows. All of them will be imported.</p>}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur-xl lg:left-64">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-6 py-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={notify} onCheckedChange={setNotify} />
            {kind === "students" ? "Send parents an SMS with how to sign in" : "Send everyone an SMS with how to sign in"}
          </label>
          <p className="flex-1 text-right text-sm text-muted-foreground">
            {dirty ? "Check your changes before importing." : summary.withErrors ? `${summary.withErrors} row${summary.withErrors === 1 ? "" : "s"} with problems will be skipped.` : ""}
          </p>
          <Button loading={pending} disabled={dirty || !summary.ready} onClick={commit}>
            Import {summary.ready} {summary.ready === 1 ? noun : nouns}
          </Button>
        </div>
      </div>
    </div>
  );
}
