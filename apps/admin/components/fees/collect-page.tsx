"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Coins, ReceiptText, Search, SearchX } from "lucide-react";
import { PAYMENT_MODE_LABEL, rupees, type DuesList, type ReceiptList } from "@erp/contracts";
import { Avatar, Badge, Card, EmptyState, PageHeader, Skeleton, cn, pluralize } from "@erp/ui";
import { formatTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { RequirePermission } from "../page-state";
import { ReceiptDialog } from "./receipt";
import { DueBadge, todayInIndia } from "./shared";

export function CollectPage() {
  return (
    <RequirePermission permission={["fees.view", "fees.collect"]}>
      <Collect />
    </RequirePermission>
  );
}

function Collect() {
  const { can } = useSession();
  const router = useRouter();
  const today = todayInIndia();
  const [text, setText] = React.useState("");
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState(0);
  const [open, setOpen] = React.useState<string | null>(null);
  const searchable = can("fees.view") || can("recovery.view");

  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const results = useApi<DuesList>(searchable && q.length >= 2 ? "/fees/dues" : null, { q, status: "all" });
  const todays = useApi<ReceiptList>(can("fees.view") ? "/fees/receipts" : null, { from: today, to: today, limit: 8 });
  const rows = q.length >= 2 ? (results.data?.rows.slice(0, 8) ?? []) : [];

  const [lastQ, setLastQ] = React.useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setActive(0);
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (!rows.length) return;
    if (e.key === "ArrowDown") setActive((a) => Math.min(rows.length - 1, a + 1));
    else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
    else if (e.key === "Enter") router.push(`/fees/students/${rows[active]!.student.id}`);
    else return;
    e.preventDefault();
  };

  const t = todays.data?.totals;

  return (
    <div className="pb-10">
      <PageHeader title="Collect fees" description="Take fees at the counter: find the student, tick what they are paying for, and print the receipt." />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Student search" className="space-y-3">
          <Card className="p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKey}
                disabled={!searchable}
                placeholder="Student's name or admission number"
                aria-label="Find a student"
                role="combobox"
                aria-expanded={rows.length > 0}
                aria-controls="fee-search-results"
                className="h-14 w-full rounded-xl bg-transparent pl-12 pr-4 text-lg outline-none placeholder:text-muted-foreground/70"
              />
            </div>
          </Card>
          {!searchable && (
            <Note tone="warning">Finding a student needs &quot;See fees, dues and receipts&quot;. Ask the school admin to add it to your role.</Note>
          )}

          {q.length >= 2 ? (
            results.error && !results.data ? (
              <Note tone="danger">That search didn&apos;t work. Try again.</Note>
            ) : !results.data || results.loading ? (
              <Skeleton className="h-48" />
            ) : rows.length === 0 ? (
              <Card>
                <EmptyState icon={SearchX} title="No student found" description={`Nobody this year matches "${q}". Try the admission number.`} />
              </Card>
            ) : (
              <Card className="overflow-hidden p-0">
                <ul id="fee-search-results" role="listbox" className="divide-y">
                  {rows.map((r, i) => (
                    <li key={r.student.id} role="option" aria-selected={i === active}>
                      <Link
                        href={`/fees/students/${r.student.id}`}
                        onMouseEnter={() => setActive(i)}
                        className={cn("flex items-center gap-3 px-4 py-3 transition", i === active ? "bg-primary/5" : "hover:bg-muted/40")}
                      >
                        <Avatar name={r.student.name} size={38} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{r.student.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {r.student.admissionNo} · {r.student.section}
                            {r.guardian ? ` · ${r.guardian.name}` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          <DueBadge status={r.status} paid={r.paid} />
                          {r.due > 0 && (
                            <span className={cn("mt-1 block text-sm font-semibold tabular-nums", r.overdue > 0 && "text-danger")}>{rupees(r.due)}</span>
                          )}
                        </span>
                        <ArrowRight className={cn("size-4 text-muted-foreground transition", i === active && "translate-x-0.5 text-primary-ink")} />
                      </Link>
                    </li>
                  ))}
                </ul>
                {(results.data?.rows.length ?? 0) > rows.length && (
                  <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
                    {pluralize(results.data!.rows.length - rows.length, "more student")} match. Type more of the name.
                  </p>
                )}
              </Card>
            )
          ) : (
            <Card className="flex items-center gap-4 p-5 text-sm text-muted-foreground">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary-soft-foreground">
                <Coins className="size-5" />
              </span>
              <p>
                Type two letters of the name, or the admission number. Use the arrow keys and Enter to open a student, then{" "}
                <span className="font-medium text-foreground">Collect fee</span>.
              </p>
            </Card>
          )}
        </section>

        {can("fees.view") && (
          <section aria-labelledby="today-title" className="space-y-3">
            <Card className="overflow-hidden p-0">
              <div className="border-b bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-5">
                <p id="today-title" className="text-[13px] font-medium text-muted-foreground">
                  Received today
                </p>
                <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{t ? rupees(t.amount) : "–"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t ? pluralize(t.count, "paid receipt") : "Loading"}
                  {t?.byMode.length ? ` · ${t.byMode.map((m) => `${PAYMENT_MODE_LABEL[m.mode]} ${rupees(m.amount)}`).join(", ")}` : ""}
                </p>
              </div>
              {!todays.data ? (
                <Skeleton className="m-4 h-32" />
              ) : todays.data.items.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">No receipts yet today.</p>
              ) : (
                <ul className="divide-y">
                  {todays.data.items.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(r.id)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-muted/40"
                      >
                        <ReceiptText className={cn("size-4 shrink-0", r.status === "cancelled" ? "text-muted-foreground" : "text-success")} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{r.student.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {formatTime(r.createdAt)} · {PAYMENT_MODE_LABEL[r.mode]}
                            {r.source === "online" ? " in the app" : ""}
                          </span>
                        </span>
                        {r.status === "cancelled" ? (
                          <Badge tone="danger">Cancelled</Badge>
                        ) : (
                          <span className="text-sm font-semibold tabular-nums">{rupees(r.amount)}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Link
                href="/fees/receipts"
                className="flex items-center justify-center gap-1.5 border-t px-5 py-3 text-sm font-medium text-primary-ink hover:bg-muted/40"
              >
                All receipts <ArrowRight className="size-4" />
              </Link>
            </Card>
          </section>
        )}
      </div>

      <ReceiptDialog id={open} onOpenChange={(v) => !v && setOpen(null)} onChanged={todays.reload} />
    </div>
  );
}
