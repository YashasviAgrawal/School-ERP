"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, Download, FileSpreadsheet, FileUp, GraduationCap, History, Lightbulb, UsersRound, XCircle } from "lucide-react";
import { IMPORT_KIND_LABEL, type ImportKind, type ImportListItem, type ImportPreview } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile, fileSize, uploadFile } from "@/lib/files";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";

export function ImportsPage() {
  return (
    <RequirePermission permission={["students.import", "staff.manage"]}>
      <Imports />
    </RequirePermission>
  );
}

const KINDS: { kind: ImportKind; icon: typeof GraduationCap; title: string; blurb: string; tips: string[] }[] = [
  {
    kind: "students",
    icon: GraduationCap,
    title: "Students",
    blurb: "The whole school, or a new batch of admissions, with their parents.",
    tips: [
      "One row per student. Classes as you write them: 6, VI, Class 6 or 6A.",
      "Parents sign in to the app with the mobile numbers given; brothers and sisters with the same number are linked.",
      "Admission and roll numbers left blank are given automatically.",
      "Dates as 21/08/2015. Your own file works too: we match its column names.",
    ],
  },
  {
    kind: "staff",
    icon: UsersRound,
    title: "Staff",
    blurb: "Teachers and office staff with their roles and profiles.",
    tips: [
      "One row per person, each with a 10-digit mobile number: they sign in by SMS code.",
      "Role as named in Roles & permissions (Teacher, Accountant…). Blank means Teacher.",
      "Class and subject teachers are chosen afterwards in Teachers > Classes and class teachers.",
    ],
  },
];

function Imports() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can } = useSession();
  const allowed = KINDS.filter((k) => (k.kind === "students" ? can("students.import") : can("staff.manage")));
  const asked = params.get("kind") as ImportKind | null;
  const kind = allowed.find((k) => k.kind === asked)?.kind ?? allowed[0]!.kind;
  const meta = KINDS.find((k) => k.kind === kind)!;

  const history = useApi<ImportListItem[]>("/imports");
  const [templateBusy, setTemplateBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState<File | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const pickKind = (k: ImportKind) => {
    setError(null);
    router.replace(`${pathname}?kind=${k}`, { scroll: false });
  };

  const template = async () => {
    setTemplateBusy(true);
    try {
      await downloadFile(`/imports/template/${kind}`, `${IMPORT_KIND_LABEL[kind]} template.xlsx`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTemplateBusy(false);
    }
  };

  const upload = async (file: File) => {
    setError(null);
    const ext = file.name.toLowerCase().split(".").pop();
    if (ext !== "xlsx" && ext !== "csv") return setError("Pick an Excel file (.xlsx) or a CSV. An old .xls file can be saved as .xlsx from Excel.");
    if (file.size > 10 * 1024 * 1024) return setError("That file is over 10 MB. Split it into a few files of a few thousand rows each.");
    setUploading(file);
    try {
      const attached = await uploadFile("import", file);
      const preview = await api.post<ImportPreview>("/imports", { ...attached, kind });
      router.push(`/imports/${preview.id}`);
    } catch (e) {
      setError(errorMessage(e));
      setUploading(null);
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const pending = history.data?.filter((h) => h.status === "previewed") ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Students"
        title="Import from Excel"
        description="Bring in many students or staff at once. Every row is checked against your school first; nothing is saved until you import."
      />

      {allowed.length > 1 && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2" role="tablist" aria-label="What to import">
          {allowed.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={kind === k.kind}
              onClick={() => pickKind(k.kind)}
              className={cn(
                "flex items-center gap-4 rounded-2xl border bg-card p-4 text-left transition",
                kind === k.kind ? "border-primary-ink ring-4 ring-primary-ink/10" : "hover:border-primary-ink/30",
              )}
            >
              <span
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-xl",
                  kind === k.kind ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                <k.icon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{k.title}</span>
                <span className="block text-sm text-muted-foreground">{k.blurb}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {pending.some((p) => p.kind === kind) && (
        <Note tone="info" className="mb-6" title="An import is waiting">
          {pending
            .filter((p) => p.kind === kind)
            .slice(0, 1)
            .map((p) => (
              <span key={p.id}>
                {p.fileName}, checked {timeAgo(p.createdAt).toLowerCase()}, isn&apos;t imported yet.{" "}
                <Link href={`/imports/${p.id}`} className="font-medium underline underline-offset-2">
                  Carry on with it
                </Link>
              </span>
            ))}
        </Note>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card className="p-6">
            <Step n={1} title="Download the template">
              <p className="text-sm text-muted-foreground">
                The columns we need, drop-downs for gender, blood group and {kind === "students" ? "your classes" : "roles"}, and an example row to copy.
                Already keep a sheet? Upload it as it is.
              </p>
              <Button variant="outline" className="mt-4" onClick={() => void template()} loading={templateBusy}>
                <Download /> {IMPORT_KIND_LABEL[kind]} template
              </Button>
            </Step>
          </Card>

          <Card className="p-6">
            <Step n={2} title="Upload the filled sheet">
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
                aria-label="Excel or CSV file"
              />
              <button
                type="button"
                disabled={Boolean(uploading)}
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const f = e.dataTransfer.files[0];
                  if (f) void upload(f);
                }}
                className={cn(
                  "mt-4 flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition",
                  dragging ? "border-primary-ink bg-primary/5" : "border-border hover:border-primary-ink/40 hover:bg-muted/40",
                  uploading && "cursor-wait",
                )}
              >
                {uploading ? (
                  <>
                    <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
                      <FileSpreadsheet className="size-6 animate-pulse" />
                    </div>
                    <p className="font-medium">Checking {uploading.name}…</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {fileSize(uploading.size)}. Every row is checked against your {kind === "students" ? "classes and students" : "staff and roles"}.
                    </p>
                    <Skeleton className="mt-4 h-1.5 w-48" />
                  </>
                ) : (
                  <>
                    <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                      <FileUp className="size-6" />
                    </div>
                    <p className="font-medium">Drop the file here, or click to choose</p>
                    <p className="mt-1 text-sm text-muted-foreground">Excel (.xlsx) or CSV, up to 10 MB</p>
                  </>
                )}
              </button>
              {error && (
                <Note tone="danger" className="mt-4">
                  {error}
                </Note>
              )}
            </Step>
          </Card>

          <Card className="p-6">
            <Step n={3} title="Check, fix and import">
              <p className="text-sm text-muted-foreground">
                You&apos;ll see every row with anything to fix marked on its cell. Fix rows here or leave them out, then import the rest in one go.
              </p>
            </Step>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="mb-3 flex items-center gap-2 font-semibold">
              <Lightbulb className="size-4 text-warning" /> Good to know
            </h2>
            <ul className="space-y-3 text-sm">
              {meta.tips.map((t) => (
                <li key={t} className="flex gap-2.5">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" />
                  <span className="text-muted-foreground">{t}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="overflow-hidden">
            <h2 className="flex items-center gap-2 border-b px-6 py-4 font-semibold">
              <History className="size-4 text-muted-foreground" /> Recent imports
            </h2>
            {history.error ? (
              <ErrorState error={history.error} onRetry={history.reload} />
            ) : !history.data ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : history.data.length === 0 ? (
              <EmptyState icon={FileSpreadsheet} title="None yet" description="Imports you check and import appear here." className="py-8" />
            ) : (
              <ul className="divide-y">
                {history.data.slice(0, 8).map((h) => (
                  <HistoryRow key={h.id} h={h} />
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary-ink">{n}</div>
      <div className="min-w-0 flex-1">
        <h2 className="mb-1 font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function HistoryRow({ h }: { h: ImportListItem }) {
  const status =
    h.status === "committed" ? (
      <span className="inline-flex items-center gap-1 text-success">
        <CheckCircle2 className="size-3.5" />{" "}
        {pluralize(h.result?.imported ?? 0, h.kind === "students" ? "student" : "person", h.kind === "students" ? "students" : "people")} imported
      </span>
    ) : h.status === "discarded" ? (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <XCircle className="size-3.5" /> Discarded
      </span>
    ) : (
      <Badge tone="warning">Not imported yet</Badge>
    );
  return (
    <li>
      <Link href={`/imports/${h.id}`} className="group flex items-center gap-3 px-6 py-3 transition hover:bg-muted/40">
        <FileSpreadsheet className="size-5 shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{h.fileName}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>
              {IMPORT_KIND_LABEL[h.kind]} · {timeAgo(h.committedAt ?? h.createdAt)}
            </span>
            {status}
          </div>
        </div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
      </Link>
    </li>
  );
}
