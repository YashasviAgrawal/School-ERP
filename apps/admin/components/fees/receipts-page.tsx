"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, Banknote, FileSpreadsheet, ReceiptText, Search } from "lucide-react";
import { PAYMENT_MODES, PAYMENT_MODE_LABEL, rupees, type PaymentMode, type ReceiptList, type ReceiptRow, type RefundList, paidBy } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, Table, TBody, TD, TH, THead, TR, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { formatTime } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { addDays, shortDay } from "../attendance/shared";
import { ReceiptDialog } from "./receipt";
import { todayInIndia } from "./shared";

export function ReceiptsPage() {
  return (
    <RequirePermission permission="fees.view">
      <Receipts />
    </RequirePermission>
  );
}

type Range = "today" | "week" | "month" | "year" | "custom";

function rangeOf(r: Range, today: string, custom: { from: string; to: string }) {
  if (r === "today") return { from: today, to: today };
  if (r === "week") return { from: addDays(today, -6), to: today };
  if (r === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (r === "custom") return custom;
  return { from: undefined, to: undefined };
}

function Receipts() {
  const today = todayInIndia();
  const [range, setRange] = React.useState<Range>("month");
  const [custom, setCustom] = React.useState({ from: addDays(today, -30), to: today });
  const [mode, setMode] = React.useState<PaymentMode | "">("");
  const [status, setStatus] = React.useState<"" | "paid" | "cancelled">("");
  const [source, setSource] = React.useState<"" | "counter" | "online">("");
  const [text, setText] = React.useState("");
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const [exporting, setExporting] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const { from, to } = rangeOf(range, today, custom);
  const query = { from, to, mode: mode || undefined, status: status || undefined, source: source || undefined, q: q || undefined };
  const first = useApi<ReceiptList>("/fees/receipts", query);
  const refunds = useApi<RefundList>("/fees/refunds", { from, to });
  const [more, setMore] = React.useState<ReceiptRow[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);

  const key = JSON.stringify(query);
  const [lastKey, setLastKey] = React.useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setMore([]);
    setNext(null);
  }
  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(first.data?.items ?? []), ...more].filter((r) => !seen.has(r.id) && seen.add(r.id));
  }, [first.data, more]);
  const cursor = more.length ? next : (first.data?.nextCursor ?? null);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<ReceiptList>("/fees/receipts", { query: { ...query, cursor } });
      setMore((m) => [...m, ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const exportXlsx = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => Boolean(e[1]))).toString();
      await downloadFile(`/fees/receipts/export${qs ? `?${qs}` : ""}`, "Fee receipts.xlsx");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const totals = first.data?.totals;

  return (
    <div className="pb-10">
      <PageHeader
        title="Receipts"
        description="Every receipt, at the counter and in the app. Open one to print it again or cancel it."
        actions={
          <Button variant="outline" onClick={() => void exportXlsx()} loading={exporting} disabled={!totals?.count}>
            <FileSpreadsheet /> Export to Excel
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Dates">
          {(
            [
              ["today", "Today"],
              ["week", "7 days"],
              ["month", "This month"],
              ["year", "This year"],
              ["custom", "Dates"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={range === k}
              onClick={() => setRange(k)}
              className={cn("h-8 rounded-lg px-3 text-sm font-medium text-muted-foreground transition", range === k && "bg-card text-foreground shadow-soft")}
            >
              {label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="From"
              value={custom.from}
              max={custom.to}
              onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
              className="h-9 w-40"
            />
            <span className="text-sm text-muted-foreground">to</span>
            <Input
              type="date"
              aria-label="To"
              value={custom.to}
              min={custom.from}
              max={today}
              onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
              className="h-9 w-40"
            />
          </div>
        )}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Student or receipt number"
            className="h-9 pl-9"
            aria-label="Search receipts"
          />
        </div>
      </div>
      <div className="mb-5 flex flex-wrap gap-2">
        <Select aria-label="Paid by" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode | "")} className="h-9 w-48">
          <option value="">Every way of paying</option>
          {PAYMENT_MODES.map((m) => (
            <option key={m} value={m}>
              {PAYMENT_MODE_LABEL[m]}
            </option>
          ))}
        </Select>
        <Select aria-label="Where" value={source} onChange={(e) => setSource(e.target.value as typeof source)} className="h-9 w-48">
          <option value="">Counter and app</option>
          <option value="counter">At the counter</option>
          <option value="online">In the app</option>
        </Select>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="h-9 w-48">
          <option value="">Paid and cancelled</option>
          <option value="paid">Paid</option>
          <option value="cancelled">Cancelled</option>
        </Select>
      </div>

      {totals && (
        <div className="mb-5 grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
          <Card className="p-4">
            <p className="text-[13px] font-medium text-muted-foreground">{status === "cancelled" ? "Cancelled" : "Received"}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{rupees(totals.amount)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {status === "cancelled" ? pluralize(totals.count, "cancelled receipt") : pluralize(totals.count, "paid receipt")}
              {from ? ` · ${from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to!)}`}` : " this year"}
            </p>
          </Card>
          <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
            {totals.byMode.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing received in these dates.</p>
            ) : (
              totals.byMode.map((m) => (
                <div key={m.mode}>
                  <p className="text-xs text-muted-foreground">
                    {PAYMENT_MODE_LABEL[m.mode]} · {m.count}
                  </p>
                  <p className="font-semibold tabular-nums">{rupees(m.amount)}</p>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {refunds.data && refunds.data.items.length > 0 && <Refunds list={refunds.data} />}

      {first.error && !first.data ? (
        <ErrorState error={first.error} onRetry={first.reload} />
      ) : !first.data ? (
        <Skeleton className="h-96" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState icon={ReceiptText} title="No receipts" description={q ? `Nothing matches "${q}".` : "None in these dates. Try a wider range."} />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden p-0 transition-opacity", first.loading && "opacity-60")}>
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Receipt</TH>
                <TH>Student</TH>
                <TH>Paid by</TH>
                <TH>Taken by</TH>
                <TH className="text-right">Amount</TH>
              </TR>
            </THead>
            <TBody>
              {items.map((r) => (
                <TR key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
                  <TD>
                    <button type="button" className="text-left focus-visible:outline-none" onClick={() => setOpen(r.id)}>
                      <span className="block font-mono text-sm font-medium">{r.number}</span>
                      <span className="block text-xs text-muted-foreground">
                        {shortDay(r.paidOn)}
                        {r.paidOn === today ? `, ${formatTime(r.createdAt)}` : ""}
                      </span>
                    </button>
                  </TD>
                  <TD>
                    <span className="block font-medium">{r.student.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.student.admissionNo}
                      {r.student.section ? ` · ${r.student.section}` : ""}
                    </span>
                  </TD>
                  <TD>
                    <span className="flex items-center gap-1.5">
                      {PAYMENT_MODE_LABEL[r.mode]}
                      {r.source === "online" && <Badge tone="info">App</Badge>}
                    </span>
                    {r.reference && <span className="block max-w-40 truncate font-mono text-xs text-muted-foreground">{r.reference}</span>}
                  </TD>
                  <TD className="text-muted-foreground">{r.collectedByName}</TD>
                  <TD className="text-right">
                    {r.status === "cancelled" ? (
                      <span className="inline-flex items-center gap-2">
                        <Badge tone="danger">Cancelled</Badge>
                        <span className="tabular-nums text-muted-foreground line-through">{rupees(r.amount)}</span>
                      </span>
                    ) : (
                      <span className="font-semibold tabular-nums">{rupees(r.amount)}</span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      {cursor && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" size="sm" onClick={() => void loadMore()} loading={loadingMore}>
            Show more
          </Button>
        </div>
      )}

      <ReceiptDialog id={open} onOpenChange={(v) => !v && setOpen(null)} onChanged={first.reload} />
    </div>
  );
}

/** Money that went back out, or on into next year, in the same dates: so the day's cash adds up. */
function Refunds({ list }: { list: RefundList }) {
  const [all, setAll] = React.useState(false);
  const rows = all ? list.items : list.items.slice(0, 5);
  return (
    <Card className="mb-5 overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b px-5 py-3">
        <h2 className="font-semibold">Refunds and carry-overs</h2>
        <div className="flex gap-6 text-sm">
          <span>
            <span className="text-muted-foreground">Handed back </span>
            <span className="font-semibold tabular-nums">{rupees(list.totals.refunded)}</span>
          </span>
          <span>
            <span className="text-muted-foreground">Carried into next year </span>
            <span className="font-semibold tabular-nums">{rupees(list.totals.carried)}</span>
          </span>
        </div>
      </div>
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/fees/students/${r.student.id}`} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-muted/40">
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-xl",
                  r.cancelled
                    ? "bg-muted text-muted-foreground"
                    : r.kind === "refund"
                      ? "bg-warning-soft text-warning"
                      : "bg-primary-soft text-primary-soft-foreground",
                )}
              >
                {r.kind === "refund" ? <Banknote className="size-4" /> : <ArrowRight className="size-4" />}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium">
                  {r.student.name} <span className="font-normal text-muted-foreground">· {r.student.admissionNo}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {r.kind === "refund" ? `Refund${r.mode ? ` ${paidBy(r.mode)}` : ""}` : `Carried into ${r.toSession}`} · {shortDay(r.on)} · {r.byName}
                  {r.reason ? ` · ${r.reason}` : ""}
                </span>
              </span>
              {r.cancelled && <Badge tone="neutral">Undone</Badge>}
              <span className={cn("text-sm font-semibold tabular-nums", r.cancelled && "text-muted-foreground line-through")}>{rupees(r.amount)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {list.items.length > 5 && (
        <div className="border-t px-5 py-2">
          <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>
            {all ? "Show fewer" : `Show all ${list.items.length}`}
          </Button>
        </div>
      )}
    </Card>
  );
}
