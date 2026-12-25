"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Pencil,
  PartyPopper,
  Search,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { IMPORT_KIND_LABEL, type ImportColumn, type ImportPreview, type ImportRow } from "@erp/contracts";
import {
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
  Skeleton,
  StatCard,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";

export function ImportPreviewPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={["students.import", "staff.manage"]}>
      <Preview id={id} />
    </RequirePermission>
  );
}

type Filter = "all" | "errors" | "warnings" | "ready";
const PAGE = 100;

const noun = (b: Pick<ImportPreview, "kind">, n: number) =>
  pluralize(n, b.kind === "students" ? "student" : "person", b.kind === "students" ? "students" : "people");
const rowState = (r: ImportRow) => (r.errors.length ? "errors" : r.warnings.length ? "warnings" : "ready");

function Preview({ id }: { id: string }) {
  const batch = useApi<ImportPreview>(`/imports/${id}`);
  const b = batch.data;
  if (batch.error) return <ErrorState error={batch.error} onRetry={batch.reload} />;
  if (!b)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-16 w-96" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );

  const header = (
    <>
      <Link href={`/imports?kind=${b.kind}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Import from Excel
      </Link>
      <PageHeader
        eyebrow={`${IMPORT_KIND_LABEL[b.kind]} import`}
        title={b.fileName}
        description={
          <>
            {pluralize(b.totalRows, "row")}
            {b.kind === "students" && b.sessionName ? ` into ${b.sessionName}` : ""}, checked {timeAgo(b.createdAt).toLowerCase()}
            {b.createdBy ? ` by ${b.createdBy}` : ""}.
          </>
        }
      />
    </>
  );

  if (b.status === "committed") return <Done b={b} header={header} />;
  if (b.status === "discarded")
    return (
      <div>
        {header}
        <EmptyState
          icon={XCircle}
          title="This import was discarded"
          description="Nothing from it was saved. Upload the file again to start over."
          action={
            <Button asChild>
              <Link href={`/imports?kind=${b.kind}`}>
                <Upload /> Upload a file
              </Link>
            </Button>
          }
        />
      </div>
    );
  return <Checking b={b} header={header} onChange={(next) => batch.setData(next)} />;
}

/* ------------------------------------------------------------ checking */

function Checking({ b, header, onChange }: { b: ImportPreview; header: React.ReactNode; onChange: (b: ImportPreview) => void }) {
  const router = useRouter();
  const s = b.summary;
  const [filter, setFilter] = React.useState<Filter>(s.withErrors ? "errors" : "all");
  const [q, setQ] = React.useState("");
  const [limit, setLimit] = React.useState(PAGE);
  const [editing, setEditing] = React.useState<ImportRow | null>(null);
  const [removing, setRemoving] = React.useState<ImportRow | null>(null);
  const [confirm, setConfirm] = React.useState<"commit" | "discard" | null>(null);
  const [reportBusy, setReportBusy] = React.useState(false);

  // once every row is fixed, the "to fix" view would be empty: show them all
  const [lastErrors, setLastErrors] = React.useState(s.withErrors);
  if (lastErrors !== s.withErrors) {
    setLastErrors(s.withErrors);
    if (!s.withErrors && filter === "errors") setFilter("all");
  }

  const headers = Object.fromEntries(b.columns.map((c) => [c.key, c.header.replace(/\*$/, "")]));
  const needle = q.trim().toLowerCase();
  const rows = b.rows.filter(
    (r) =>
      (filter === "all" || rowState(r) === filter || (filter === "warnings" && r.warnings.length > 0 && !r.errors.length)) &&
      (!needle || Object.values(r.values).some((v) => v.toLowerCase().includes(needle)) || String(r.line) === needle),
  );
  const shown = rows.slice(0, limit);

  const edit = async (body: { line: number; values?: Record<string, string>; remove?: true }) => {
    const next = await api.patch<ImportPreview>(`/imports/${b.id}`, { rows: [body] });
    onChange(next);
    return next;
  };

  const report = async () => {
    setReportBusy(true);
    try {
      await downloadFile(`/imports/${b.id}/problems`, "Rows to fix.xlsx");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setReportBusy(false);
    }
  };

  const tabs: { v: Filter; label: string; n: number; tone?: string }[] = [
    { v: "all", label: "All rows", n: s.total },
    { v: "errors", label: "To fix", n: s.withErrors, tone: "text-danger" },
    { v: "warnings", label: "Warnings", n: s.withWarnings, tone: "text-warning" },
    { v: "ready", label: "Ready", n: s.ready - s.withWarnings, tone: "text-success" },
  ];

  return (
    <div className="pb-24">
      {header}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Ready to import" value={s.ready} icon={CheckCircle2} tone="success" hint={`of ${pluralize(s.total, "row")}`} />
        <StatCard
          label="To fix"
          value={s.withErrors}
          icon={AlertCircle}
          tone={s.withErrors ? "danger" : "success"}
          hint={s.withErrors ? "Fix them here, or leave them out" : "Nothing to fix"}
        />
        <StatCard label="With a warning" value={s.withWarnings} icon={AlertTriangle} tone="warning" hint="Imported as they are" />
        {b.kind === "students" ? (
          <StatCard label="Brothers and sisters" value={s.siblings} icon={Info} tone="info" hint="Share their parents' sign-in" />
        ) : (
          <StatCard label="Columns matched" value={b.columns.length} icon={FileSpreadsheet} tone="info" />
        )}
      </div>

      {b.unknownColumns.length > 0 && (
        <Note tone="info" className="mb-6" title={`${pluralize(b.unknownColumns.length, "column")} left out`}>
          We didn&apos;t recognise {b.unknownColumns.map((c) => `"${c}"`).join(", ")}, so {b.unknownColumns.length === 1 ? "it isn't" : "they aren't"} imported.
          Everything else was matched to our columns.
        </Note>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
          <div className="inline-flex w-fit flex-wrap rounded-lg bg-muted p-1" role="tablist" aria-label="Rows">
            {tabs.map((t) => (
              <button
                key={t.v}
                type="button"
                role="tab"
                aria-selected={filter === t.v}
                onClick={() => {
                  setFilter(t.v);
                  setLimit(PAGE);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition",
                  filter === t.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                <span className={cn("tabular-nums", t.n ? t.tone : "text-muted-foreground")}>{t.n}</span>
              </button>
            ))}
          </div>
          <div className="relative flex-1 lg:max-w-xs lg:ml-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a name, number or row" className="pl-9" aria-label="Find in the rows" />
          </div>
        </div>

        {shown.length === 0 ? (
          <EmptyState
            icon={filter === "errors" ? CheckCircle2 : Search}
            title={filter === "errors" && !needle ? "Nothing left to fix" : "No rows here"}
            description={filter === "errors" && !needle ? "Every row is ready to import." : "Try another filter or search."}
            compact
          />
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur">
                <tr>
                  <th className="sticky left-0 z-30 border-b bg-muted px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">Row</th>
                  <th className="min-w-64 border-b px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">What to know</th>
                  {b.columns.map((c) => (
                    <th key={c.key} className="whitespace-nowrap border-b px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                      {headers[c.key]}
                      {c.required && <span className="ml-0.5 text-danger">*</span>}
                    </th>
                  ))}
                  <th className="sticky right-0 z-30 border-b bg-muted px-3 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <PreviewRow key={r.line} r={r} columns={b.columns} headers={headers} onEdit={() => setEditing(r)} onRemove={() => setRemoving(r)} />
                ))}
              </tbody>
            </table>
            {rows.length > shown.length && (
              <div className="flex justify-center border-t p-3">
                <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                  Show {Math.min(PAGE, rows.length - shown.length)} more of {rows.length - shown.length}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur lg:pl-64">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-8">
          <span className="mr-auto text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{noun(b, s.ready)}</span> ready
            {s.withErrors ? (
              <>
                {" "}
                · <span className="font-medium text-danger">{s.withErrors}</span> to fix
              </>
            ) : null}
          </span>
          {s.withErrors > 0 && (
            <Button variant="ghost" onClick={() => void report()} loading={reportBusy}>
              <Download /> Rows to fix
            </Button>
          )}
          <Button variant="outline" onClick={() => setConfirm("discard")}>
            Discard
          </Button>
          <Button onClick={() => setConfirm("commit")} disabled={!s.ready}>
            {s.withErrors ? `Import ${s.ready}, leave out ${s.withErrors}` : `Import ${noun(b, s.ready)}`}
          </Button>
        </div>
      </div>

      <EditRowDialog
        row={editing}
        columns={b.columns}
        headers={headers}
        onClose={() => setEditing(null)}
        onSave={async (values) => {
          const line = editing!.line;
          const next = await edit({ line, values });
          const after = next.rows.find((x) => x.line === line);
          if (after && !after.errors.length) toast.success(`Row ${line} is ready`);
          else if (after) toast.warning(`Row ${line} still has ${pluralize(after.errors.length, "thing")} to fix`);
          setEditing(after && after.errors.length ? after : null);
        }}
      />

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Leave out row ${removing?.line ?? ""}?`}
        description="It is taken out of this import. The file you uploaded isn't changed."
        confirmLabel="Leave it out"
        tone="danger"
        onConfirm={async () => {
          await edit({ line: removing!.line, remove: true });
          toast.success(`Row ${removing!.line} left out`);
        }}
      />

      <ConfirmDialog
        open={confirm === "discard"}
        onOpenChange={(v) => !v && setConfirm(null)}
        title="Discard this import?"
        description="Nothing from this file is saved. Your fixes here are lost too."
        confirmLabel="Discard"
        tone="danger"
        onConfirm={async () => {
          await api.post(`/imports/${b.id}/discard`);
          toast.success("Import discarded");
          router.push(`/imports?kind=${b.kind}`);
        }}
      />

      <ConfirmDialog
        open={confirm === "commit"}
        onOpenChange={(v) => !v && setConfirm(null)}
        title={`Import ${noun(b, s.ready)}?`}
        description={
          b.kind === "students"
            ? `They join their sections in ${b.sessionName ?? "this year"}, and their parents can sign in to the app with the mobile numbers given.`
            : "They can sign in with their mobile numbers by SMS code, with the roles given."
        }
        confirmLabel={`Import ${s.ready}`}
        onConfirm={async () => {
          onChange(await api.post<ImportPreview>(`/imports/${b.id}/commit`, { skipErrors: s.withErrors > 0 }));
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        {s.withErrors > 0 && (
          <Note tone="warning" className="mt-4">
            {pluralize(s.withErrors, "row")} with problems {s.withErrors === 1 ? "is" : "are"} left out. Download them as &quot;Rows to fix&quot; first, to fix
            and import later.
          </Note>
        )}
      </ConfirmDialog>
    </div>
  );
}

function PreviewRow({
  r,
  columns,
  headers,
  onEdit,
  onRemove,
}: {
  r: ImportRow;
  columns: ImportColumn[];
  headers: Record<string, string>;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const state = rowState(r);
  const cellIssue = (key: string) => r.errors.find((i) => i.field === key) ?? null;
  const cellWarning = (key: string) => r.warnings.find((i) => i.field === key) ?? null;
  const Icon = state === "errors" ? AlertCircle : state === "warnings" ? AlertTriangle : CheckCircle2;
  const label = (i: { field: string | null; message: string }) => (i.field && headers[i.field] ? `${headers[i.field]}: ${i.message}` : i.message);
  return (
    <tr className="group">
      <td className="sticky left-0 z-10 border-b bg-card px-3 py-2.5 align-top group-hover:bg-muted">
        <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
          <Icon className={cn("size-4", state === "errors" ? "text-danger" : state === "warnings" ? "text-warning" : "text-success")} aria-hidden />
          {r.line}
        </span>
      </td>
      <td className="border-b px-3 py-2.5 align-top group-hover:bg-muted/50">
        <ul className="space-y-1 text-xs">
          {r.errors.map((i, n) => (
            <li key={`e${n}`} className="text-danger">
              {label(i)}
            </li>
          ))}
          {r.warnings.map((i, n) => (
            <li key={`w${n}`} className="text-warning">
              {label(i)}
            </li>
          ))}
          {r.notes.map((t, n) => (
            <li key={`n${n}`} className="text-info">
              {t}
            </li>
          ))}
          {state === "ready" && !r.notes.length && <li className="text-muted-foreground">Ready</li>}
        </ul>
      </td>
      {columns.map((c) => {
        const err = cellIssue(c.key);
        const warn = err ? null : cellWarning(c.key);
        const v = r.values[c.key] ?? "";
        const cell = (
          <td
            key={c.key}
            className={cn(
              "max-w-56 truncate whitespace-nowrap border-b px-3 py-2.5 align-top",
              err ? "bg-danger-soft text-danger" : warn ? "bg-warning-soft" : "group-hover:bg-muted/50",
            )}
          >
            {v || <span className={cn(err ? "italic" : "text-muted-foreground/50")}>{err ? "empty" : "-"}</span>}
          </td>
        );
        return err || warn ? (
          <Tooltip key={c.key} content={(err ?? warn)!.message}>
            {cell}
          </Tooltip>
        ) : (
          cell
        );
      })}
      <td className="sticky right-0 z-10 border-b bg-card px-2 py-1.5 align-top group-hover:bg-muted">
        <div className="flex gap-0.5">
          <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Fix row ${r.line}`}>
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Leave out row ${r.line}`}>
            <Trash2 />
          </Button>
        </div>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------- fix a row */

function EditRowDialog({
  row,
  columns,
  headers,
  onClose,
  onSave,
}: {
  row: ImportRow | null;
  columns: ImportColumn[];
  headers: Record<string, string>;
  onClose: () => void;
  onSave: (values: Record<string, string>) => Promise<void>;
}) {
  return (
    <Dialog open={Boolean(row)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {/* keyed by the row and its problems, so a re-check that still finds one shows the new state */}
        {row && <EditRow key={`${row.line}:${JSON.stringify(row.errors)}`} row={row} columns={columns} headers={headers} onClose={onClose} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}

function EditRow({
  row,
  columns,
  headers,
  onClose,
  onSave,
}: {
  row: ImportRow;
  columns: ImportColumn[];
  headers: Record<string, string>;
  onClose: () => void;
  onSave: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = React.useState<Record<string, string>>(() => ({ ...row.values }));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const rowLevel = [...row.errors, ...row.warnings].filter((i) => !i.field || !headers[i.field]);
  // the columns with something to fix come first
  const ordered = [...columns].sort((a, b) => Number(row.errors.some((i) => i.field === b.key)) - Number(row.errors.some((i) => i.field === a.key)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave(values);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <DialogHeader>
        <DialogTitle>Fix row {row.line}</DialogTitle>
        <DialogDescription>Change what was typed; the row is checked again when you save. Your file isn&apos;t changed.</DialogDescription>
      </DialogHeader>
      {rowLevel.length > 0 && (
        <Note tone={row.errors.some((i) => !i.field || !headers[i.field]) ? "danger" : "warning"} className="mt-4">
          {rowLevel.map((i) => i.message).join(" ")}
        </Note>
      )}
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {ordered.map((c) => {
          const err = row.errors.find((i) => i.field === c.key);
          const warn = row.warnings.find((i) => i.field === c.key);
          return (
            <Field key={c.key} label={headers[c.key]} required={c.required} error={err?.message} hint={!err ? warn?.message : undefined}>
              <Input value={values[c.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [c.key]: e.target.value }))} maxLength={300} />
            </Field>
          );
        })}
      </div>
      {error && (
        <Note tone="danger" className="mt-4">
          {error}
        </Note>
      )}
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Check again
        </Button>
      </DialogFooter>
    </form>
  );
}

/* ----------------------------------------------------------------- done */

function Done({ b, header }: { b: ImportPreview; header: React.ReactNode }) {
  const r = b.result;
  const facts =
    b.kind === "students"
      ? [
          { label: "Students imported", value: r?.imported ?? 0 },
          { label: "Sections they joined", value: r?.sections ?? 0 },
          { label: "Parent sign-ins", value: r?.parentLogins ?? 0, hint: "Brothers and sisters share one" },
          {
            label: "New to the app",
            value: r?.newAccounts ?? 0,
            hint:
              (r?.parentLogins ?? 0) > (r?.newAccounts ?? 0)
                ? `${(r?.parentLogins ?? 0) - (r?.newAccounts ?? 0)} already signed in here as parents`
                : "Each signs in with an SMS code",
          },
        ]
      : [
          { label: "Staff imported", value: r?.imported ?? 0 },
          {
            label: "New to the app",
            value: r?.newAccounts ?? 0,
            hint:
              (r?.imported ?? 0) > (r?.newAccounts ?? 0)
                ? `${(r?.imported ?? 0) - (r?.newAccounts ?? 0)} already had an account`
                : "Each signs in with an SMS code",
          },
        ];
  return (
    <div>
      {header}
      <Card className="overflow-hidden">
        <div className="flex flex-col items-center bg-gradient-to-b from-success-soft/70 to-transparent px-6 pb-8 pt-10 text-center">
          <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-success text-white shadow-soft">
            <PartyPopper className="size-7" />
          </div>
          <h2 className="text-xl font-semibold">{noun(b, r?.imported ?? 0)} imported</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {b.committedAt ? formatDateTime(b.committedAt) : ""}
            {r?.skipped ? ` · ${pluralize(r.skipped, "row")} left out` : ""}
          </p>
        </div>
        <dl className={cn("grid border-t", facts.length === 4 ? "grid-cols-2 md:grid-cols-4" : "grid-cols-2")}>
          {facts.map((f, i) => (
            <div key={f.label} className={cn("px-6 py-5", i % 2 && "border-l", i >= 2 && "border-t md:border-t-0", i === 2 && "md:border-l")}>
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{f.value}</dd>
              {f.hint && <dd className="mt-0.5 text-xs text-muted-foreground">{f.hint}</dd>}
            </div>
          ))}
        </dl>
      </Card>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="outline" asChild>
          <Link href={`/imports?kind=${b.kind}`}>
            <Upload /> Import another file
          </Link>
        </Button>
        <Button asChild>
          <Link href={b.kind === "students" ? "/students" : "/staff"}>See the {b.kind === "students" ? "students" : "staff"}</Link>
        </Button>
      </div>
    </div>
  );
}
