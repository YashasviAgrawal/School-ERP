"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BellRing, CircleCheck, Coins, FileSpreadsheet, MessageSquareText, MoreHorizontal, Phone, Search, TriangleAlert, Users, X } from "lucide-react";
import { rupees, type DuesList, type DuesRow, type RemindResult } from "@erp/contracts";
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { LastWord } from "./recovery-page";
import { DueBadge, Money, shortRupees } from "./shared";
import { FollowUpDialog } from "./student-page";

export function DuesPage() {
  return (
    <RequirePermission permission={["recovery.view", "fees.view"]}>
      <Dues />
    </RequirePermission>
  );
}

const STATUSES = [
  ["overdue", "Behind"],
  ["due", "Still to pay"],
  ["paid", "Paid up"],
  ["all", "Everyone"],
] as const;
type Status = (typeof STATUSES)[number][0];

const LATE_BY = [
  ["", "Any time late"],
  ["30", "Over 30 days late"],
  ["60", "Over 60 days late"],
  ["90", "Over 90 days late"],
] as const;

/** Rows drawn at once; the rest come on "Show more". */
const PAGE = 100;
/** The most students one reminder run takes. */
const REMIND_MAX = 500;

function Dues() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const askedStatus = params.get("status");
  const status: Status = STATUSES.some(([k]) => k === askedStatus) ? (askedStatus as Status) : "overdue";
  const classId = params.get("classId") ?? "";
  const sectionId = params.get("sectionId") ?? "";
  const minDays = LATE_BY.some(([k]) => k === params.get("minDays")) ? (params.get("minDays") ?? "") : "";
  const q = params.get("q") ?? "";

  const setParams = React.useCallback(
    (next: Record<string, string>) => {
      const merged = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(next)) {
        if (v) merged.set(k, v);
        else merged.delete(k);
      }
      const qs = merged.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  // the search box: typed at once, sent after a pause
  const [text, setText] = React.useState(q);
  const [lastQ, setLastQ] = React.useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setText(q);
  }
  React.useEffect(() => {
    if (text.trim() === q) return;
    const t = setTimeout(() => setParams({ q: text.trim() }), 300);
    return () => clearTimeout(t);
  }, [text, q, setParams]);

  const query = { status, classId: classId || undefined, sectionId: sectionId || undefined, minDays: minDays || undefined, q: q || undefined };
  const { data, error, loading, reload, setData } = useApi<DuesList>("/fees/dues", query);

  // a new filter starts again: first page, nothing picked
  const filterKey = JSON.stringify(query);
  const [lastKey, setLastKey] = React.useState(filterKey);
  const [limit, setLimit] = React.useState(PAGE);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  if (lastKey !== filterKey) {
    setLastKey(filterKey);
    setLimit(PAGE);
    setPicked(new Set());
  }

  const [exporting, setExporting] = React.useState(false);
  const [noting, setNoting] = React.useState<DuesRow | null>(null);
  const [reminding, setReminding] = React.useState<DuesRow[] | null>(null);
  const [result, setResult] = React.useState<RemindResult | null>(null);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const rows = data?.rows ?? [];
  const shown = rows.slice(0, limit);
  const canRemind = Boolean(data?.can.remind);
  const klass = data?.classes.find((k) => k.id === classId);
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.student.id));
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.student.id)));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const filtered = Boolean(classId || sectionId || minDays || q);

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])));
      await downloadFile(`/fees/dues/export?${qs}`, `Fee dues ${data?.today ?? ""}.xlsx`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const remind = async (list: DuesRow[]) => {
    const r = await api.post<RemindResult>("/fees/reminders", { studentIds: list.map((x) => x.student.id) });
    setPicked(new Set());
    reload();
    if (list.length === 1 && r.skipped.length === 0) toast.success(`Reminder sent to ${pluralize(r.families, "parent")}`);
    else setResult(r);
  };

  return (
    <div className={cn(picked.size > 0 && "pb-20")}>
      <PageHeader
        eyebrow="Fees"
        title="Who owes"
        description={
          data
            ? `${data.session.name}. Who owes what, with the latest call note or reminder. Pick families to remind them together.`
            : "Who owes what, with the latest call note or reminder."
        }
        actions={
          <Button variant="outline" onClick={() => void exportXlsx()} loading={exporting} disabled={!rows.length}>
            <FileSpreadsheet /> Export to Excel
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap gap-1" role="radiogroup" aria-label="Show">
          {STATUSES.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={status === k}
              onClick={() => setParams({ status: k === "overdue" ? "" : k, minDays: k === "overdue" ? minDays : "" })}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors",
                status === k ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
              {status === k && data && (
                <span className="rounded-full bg-[rgb(20_36_0/0.12)] px-1.5 text-xs tabular-nums">{data.rows.length.toLocaleString("en-IN")}</span>
              )}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Name or admission number"
            className="h-9 pl-9"
            aria-label="Search students"
          />
        </div>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select aria-label="Class" value={classId} onChange={(e) => setParams({ classId: e.target.value, sectionId: "" })} className="h-9 w-44">
          <option value="">Every class</option>
          {data?.classes.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </Select>
        {klass && klass.sections.length > 1 && (
          <Select aria-label="Section" value={sectionId} onChange={(e) => setParams({ sectionId: e.target.value })} className="h-9 w-40">
            <option value="">Every section</option>
            {klass.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        )}
        {status === "overdue" && (
          <Select aria-label="Late by" value={minDays} onChange={(e) => setParams({ minDays: e.target.value })} className="h-9 w-48">
            {LATE_BY.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        )}
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => setParams({ classId: "", sectionId: "", minDays: "", q: "" })}>
            <X /> Clear filters
          </Button>
        )}
      </div>

      {!data ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
          <Skeleton className="h-20" />
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className={cn("transition-opacity", loading && "opacity-60")}>
          <Summary data={data} status={status} />
          <Card className="overflow-hidden">
            {rows.length === 0 ? (
              <EmptyState
                icon={status === "overdue" && !filtered ? CircleCheck : Users}
                title={status === "overdue" && !filtered ? "No one is behind" : "No students match"}
                description={
                  status === "overdue" && !filtered
                    ? "Every fee that has fallen due is paid. Reminders still go out before the next due date."
                    : "Try another class, or clear the filters."
                }
              />
            ) : (
              <Table>
                <THead>
                  <TR>
                    {canRemind && (
                      <TH className="w-10">
                        <Checkbox
                          checked={allPicked ? true : picked.size ? "indeterminate" : false}
                          onCheckedChange={toggleAll}
                          aria-label={`Pick all ${rows.length}`}
                        />
                      </TH>
                    )}
                    <TH>Student</TH>
                    <TH className="hidden md:table-cell">Parent</TH>
                    <TH className="text-right">{status === "overdue" ? "Overdue" : "Owes"}</TH>
                    <TH className="hidden sm:table-cell">Late by</TH>
                    <TH className="hidden lg:table-cell">Last word</TH>
                    <TH className="w-10">
                      <span className="sr-only">Actions</span>
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {shown.map((r) => (
                    <Row
                      key={r.student.id}
                      row={r}
                      today={data.today}
                      status={status}
                      canRemind={canRemind}
                      canCollect={data.can.collect}
                      picked={picked.has(r.student.id)}
                      onPick={() => toggle(r.student.id)}
                      onNote={() => setNoting(r)}
                      onRemind={() => setReminding([r])}
                    />
                  ))}
                </TBody>
              </Table>
            )}
            {rows.length > shown.length && (
              <div className="flex items-center justify-center gap-3 border-t p-3">
                <span className="text-sm text-muted-foreground">
                  Showing {shown.length} of {rows.length}
                </span>
                <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>
                  Show more
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}

      {picked.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 lg:pl-64">
          <div className="flex items-center gap-2 rounded-2xl border bg-popover/95 p-2 pl-4 shadow-lifted backdrop-blur animate-slide-up">
            <span className="mr-2 text-sm font-medium tabular-nums">{pluralize(picked.size, "student")} picked</span>
            <Button size="sm" onClick={() => setReminding(rows.filter((r) => picked.has(r.student.id)))} disabled={picked.size > REMIND_MAX}>
              <BellRing /> Send reminder
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => setPicked(new Set())} aria-label="Clear the picked students">
              <X />
            </Button>
          </div>
          {picked.size > REMIND_MAX && <p className="sr-only">Pick at most {REMIND_MAX} at a time.</p>}
        </div>
      )}

      {noting && data && (
        <FollowUpDialog
          open
          onOpenChange={(v) => !v && setNoting(null)}
          student={noting.student}
          today={data.today}
          onSaved={(f) =>
            setData(
              (d) =>
                d && {
                  ...d,
                  rows: d.rows.map((r) =>
                    r.student.id === noting.student.id ? { ...r, followUp: { note: f.note, promisedOn: f.promisedOn, at: f.createdAt } } : r,
                  ),
                },
            )
          }
        />
      )}
      <ConfirmDialog
        open={reminding !== null}
        onOpenChange={(v) => !v && setReminding(null)}
        tone="default"
        title={
          reminding?.length === 1 ? `Remind ${reminding[0]?.student.name}'s family?` : `Remind ${pluralize(reminding?.length ?? 0, "family", "families")}?`
        }
        description={
          reminding?.length === 1
            ? `They get a reminder for ${rupees((reminding[0]?.overdue || reminding[0]?.due) ?? 0)} in the app, and by SMS or WhatsApp as the school's notification settings say.`
            : `Each family gets one reminder with what they owe, in the app and by SMS or WhatsApp as the school's notification settings say. Families reminded the most times allowed this month are left out.`
        }
        confirmLabel="Send reminder"
        onConfirm={async () => {
          if (reminding) await remind(reminding);
        }}
      />
      <ResultDialog result={result} onOpenChange={(v) => !v && setResult(null)} />
    </div>
  );
}

function Summary({ data, status }: { data: DuesList; status: Status }) {
  const t = data.totals;
  const items = [
    { label: "Students", value: t.students.toLocaleString("en-IN") },
    { label: "Overdue", value: shortRupees(t.overdue), title: rupees(t.overdue) },
    { label: "Still to pay in all", value: shortRupees(t.due), title: rupees(t.due) },
    ...(status === "overdue" ? [] : [{ label: "Behind", value: t.defaulters.toLocaleString("en-IN") }]),
  ];
  return (
    <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((i) => (
        <div key={i.label} className="rounded-xl border bg-card px-4 py-3 shadow-soft">
          <dt className="text-xs font-medium text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold tracking-tight" title={i.title}>
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Row({
  row: r,
  today,
  status,
  canRemind,
  canCollect,
  picked,
  onPick,
  onNote,
  onRemind,
}: {
  row: DuesRow;
  today: string;
  status: Status;
  canRemind: boolean;
  canCollect: boolean;
  picked: boolean;
  onPick: () => void;
  onNote: () => void;
  onRemind: () => void;
}) {
  const amount = status === "overdue" ? r.overdue : r.due;
  return (
    <TR className={cn("group relative hover:bg-muted/40", picked && "bg-primary/5")}>
      {canRemind && (
        <TD className="relative z-10">
          <Checkbox checked={picked} onCheckedChange={onPick} aria-label={`Pick ${r.student.name}`} />
        </TD>
      )}
      <TD>
        <Link href={`/fees/students/${r.student.id}`} className="font-medium after:absolute after:inset-0 group-hover:underline">
          {r.student.name}
        </Link>
        <p className="text-xs text-muted-foreground">
          {r.student.section}
          {r.student.rollNo != null && ` · Roll ${r.student.rollNo}`} · {r.student.admissionNo}
        </p>
      </TD>
      <TD className="hidden md:table-cell">
        {r.guardian ? (
          <>
            <p className="text-sm">{r.guardian.name}</p>
            {r.guardian.phone && (
              <a href={`tel:${r.guardian.phone}`} className="relative z-10 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <Phone className="size-3" />
                {r.guardian.phone}
              </a>
            )}
          </>
        ) : (
          <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
            <TriangleAlert className="size-3.5 text-warning" />
            No parent on record
          </span>
        )}
      </TD>
      <TD className="text-right">
        {r.plan === "published" ? (
          <>
            <Money value={amount} dash className="font-semibold" />
            {status === "overdue" ? (
              r.due > r.overdue && <p className="text-xs text-muted-foreground">{rupees(r.due)} in all</p>
            ) : (
              <div className="mt-0.5">
                <DueBadge status={r.status} paid={r.paid} />
              </div>
            )}
          </>
        ) : (
          <span className="text-sm text-muted-foreground">{r.plan === "draft" ? "Plan not published" : "No fee plan"}</span>
        )}
      </TD>
      <TD className="hidden sm:table-cell">
        {r.daysOverdue > 0 ? (
          <>
            <span className="text-sm">{pluralize(r.daysOverdue, "day")}</span>
            {r.oldestDue && <p className="text-xs text-muted-foreground">since {formatDate(r.oldestDue)}</p>}
          </>
        ) : r.oldestDue ? (
          <span className="text-sm text-muted-foreground">Due {formatDate(r.oldestDue)}</span>
        ) : (
          <span className="text-sm text-muted-foreground">–</span>
        )}
      </TD>
      <TD className="hidden max-w-64 lg:table-cell">
        <LastWord row={r} today={today} />
      </TD>
      <TD className="relative z-10">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`More for ${r.student.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/fees/students/${r.student.id}`}>
                <Coins /> {canCollect ? "Open fees to collect" : "Open fees"}
              </Link>
            </DropdownMenuItem>
            {canRemind && (
              <>
                <DropdownMenuItem onSelect={onRemind} disabled={r.due <= 0}>
                  <BellRing /> Send a reminder
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onNote}>
                  <MessageSquareText /> Note a call
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </TD>
    </TR>
  );
}

/** What a reminder run did: how many families, and who was left out and why. */
function ResultDialog({ result, onOpenChange }: { result: RemindResult | null; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={result !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{result?.sent ? "Reminders sent" : "No reminders were sent"}</DialogTitle>
          <DialogDescription>
            {result?.sent
              ? `${pluralize(result.sent, "reminder")} went to ${pluralize(result.families, "parent")}.`
              : "None of the picked students could be reminded right now."}
          </DialogDescription>
        </DialogHeader>
        {result && result.skipped.length > 0 && (
          <div>
            <p className="mb-2 text-sm font-medium">Left out ({result.skipped.length})</p>
            <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
              {result.skipped.map((s) => (
                <li key={s.student.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <Link href={`/fees/students/${s.student.id}`} className="font-medium hover:underline">
                    {s.student.name}
                  </Link>
                  <span className="text-right text-muted-foreground">{s.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
