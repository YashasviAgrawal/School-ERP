"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, BellRing, CalendarClock, Coins, HandCoins, Phone, Table2, Users } from "lucide-react";
import { PAYMENT_MODE_LABEL, rupees, type DuesRow, type RecoveryView } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR, cn, pluralize } from "@erp/ui";
import { formatDate, timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { Money, RecoveryTabs, shortRupees } from "./shared";

export function RecoveryPage() {
  return (
    <RequirePermission permission="recovery.view">
      <Recovery />
    </RequirePermission>
  );
}

/**
 * The two colours of the page: blue for money that came in, orange for money
 * owed. Checked for colour blindness and contrast on the card in both themes.
 */
const VIZ = "[--money-in:#257de0] [--money-owed:#f47230] dark:[--money-in:#338ced] dark:[--money-owed:#e76624]";

function Recovery() {
  const { can } = useSession();
  const { data, error, reload } = useApi<RecoveryView>("/fees/recovery");

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className={VIZ}>
      <PageHeader
        eyebrow="Fees"
        title="Fee recovery"
        description={
          data
            ? `${data.session.name}. What has fallen due up to ${formatDate(data.today)}, and how much of it has come in.`
            : "How collection is going this year."
        }
        actions={
          <>
            {can("fees.collect") && (
              <Button asChild variant="outline">
                <Link href="/fees">
                  <Coins />
                  Collect fee
                </Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/fee-recovery/dues?status=overdue">
                <Users />
                Who is behind
              </Link>
            </Button>
          </>
        }
      />
      <RecoveryTabs />
      {!data ? (
        <Loading />
      ) : data.totals.yearPayable === 0 ? (
        <Card>
          <EmptyState
            icon={HandCoins}
            title="No fees published yet"
            description="Publish a fee plan for a class and this page fills in with what is due, what has come in and who is behind."
            action={
              can("fees.manage") ? (
                <Button asChild>
                  <Link href="/fees/plans">Set up fee plans</Link>
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Dashboard data={data} />
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 lg:grid-cols-4">
        <Skeleton className="h-44 lg:col-span-2" />
        <Skeleton className="h-44" />
        <Skeleton className="h-44" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 lg:col-span-2" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}

function Dashboard({ data }: { data: RecoveryView }) {
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Headline data={data} />
        <Tile
          icon={Users}
          label="Families behind"
          value={t.defaulters.toLocaleString("en-IN")}
          note={`of ${pluralize(t.students, "student")} with fees this year`}
          href="/fee-recovery/dues?status=overdue"
          link="See who"
        />
        <Tile
          icon={Coins}
          label="Came in this month"
          value={shortRupees(data.money.month)}
          note={
            data.money.month
              ? `${rupees(data.money.onlineMonth)} of it paid online. Today: ${data.money.today ? `${rupees(data.money.today)} on ${pluralize(data.money.receiptsToday, "receipt")}` : "nothing yet"}.`
              : "Nothing has come in this month yet."
          }
          href="/fees/receipts"
          link="Receipts"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Trend data={data} />
        <Ageing data={data} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <Classes data={data} />
        <div className="space-y-4">
          <Modes data={data} />
          <Reminders data={data} />
        </div>
      </div>

      <TopFamilies rows={data.top} today={data.today} />
    </div>
  );
}

/** The one number the page leads with: how much of what fell due has come in. */
function Headline({ data }: { data: RecoveryView }) {
  const t = data.totals;
  const share = t.expected ? Math.min(100, (t.collected / t.expected) * 100) : 0;
  return (
    <Card className="p-5 md:col-span-2">
      <p className="text-sm font-medium text-muted-foreground">Collected of what has fallen due</p>
      <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1">
        <span className="text-5xl font-semibold tracking-tight">{t.expected ? `${t.rate}%` : "–"}</span>
        <span className="pb-1.5 text-sm text-muted-foreground">
          {rupees(t.collected)} of {rupees(t.expected)}
        </span>
      </div>
      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-[color-mix(in_oklch,var(--money-in)_16%,transparent)]"
        role="meter"
        aria-label="Collected of what has fallen due"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share)}
      >
        <div className="h-full rounded-full bg-[var(--money-in)] transition-[width] duration-500" style={{ width: `${share}%` }} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Still to come in</dt>
          <dd className="font-semibold">{rupees(t.outstanding)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Late fines owed</dt>
          <dd className="font-semibold">{t.fineOwed ? rupees(t.fineOwed) : "None"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Whole year</dt>
          <dd className="font-semibold">
            {shortRupees(t.yearPaid)} <span className="font-normal text-muted-foreground">of {shortRupees(t.yearPayable)}</span>
          </dd>
        </div>
      </dl>
      {t.concession > 0 && <p className="mt-3 text-xs text-muted-foreground">Concessions this year come to {rupees(t.concession)}.</p>}
    </Card>
  );
}

function Tile({ icon: Icon, label, value, note, href, link }: { icon: typeof Users; label: string; value: string; note: string; href: string; link: string }) {
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-2 text-3xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-sm text-muted-foreground">{note}</p>
      <Link href={href} className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-medium text-primary hover:underline">
        {link}
        <ArrowRight className="size-3.5" />
      </Link>
    </Card>
  );
}

function CardTitle({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Month by month
// ---------------------------------------------------------------------------

/** Round steps for the money axis: 0, 1 L, 2 L, 3 L. */
function ticksFor(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/** One style for the whole axis, picked by its top: lakh, thousand or in full. */
function axisLabel(top: number) {
  const short = (v: number) => (Math.round(v * 10) / 10).toString();
  if (top >= 10_000_000) return (n: number) => (n ? `₹${short(n / 10_000_000)} Cr` : "₹0");
  if (top >= 100_000) return (n: number) => (n ? `₹${short(n / 100_000)} L` : "₹0");
  if (top >= 10_000) return (n: number) => (n ? `₹${short(n / 1000)}K` : "₹0");
  return (n: number) => rupees(n);
}

const SERIES = [
  { key: "collected", label: "Came in", color: "var(--money-in)" },
  { key: "due", label: "Fell due", color: "var(--money-owed)" },
] as const;

function Trend({ data }: { data: RecoveryView }) {
  const [table, setTable] = React.useState(false);
  const [hover, setHover] = React.useState<number | null>(null);
  const months = data.trend;
  const max = Math.max(0, ...months.flatMap((m) => [m.due, m.collected]));
  const ticks = ticksFor(max);
  const top = ticks[ticks.length - 1] || 1;
  const label = axisLabel(top);
  const n = months.length;
  const shown = hover === null ? null : months[hover];

  return (
    <Card className="flex flex-col lg:col-span-2">
      <CardTitle title="Month by month" description="What fell due each month, and what came in.">
        <div className="flex items-center gap-4">
          {!table && (
            <ul className="flex items-center gap-4 text-sm text-muted-foreground" aria-label="Legend">
              {SERIES.map((s) => (
                <li key={s.key} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </li>
              ))}
            </ul>
          )}
          <Button variant="ghost" size="sm" onClick={() => setTable(!table)} aria-pressed={table}>
            {table ? <BarChart3 /> : <Table2 />}
            {table ? "Chart" : "Table"}
          </Button>
        </div>
      </CardTitle>
      {table ? (
        <Table>
          <THead>
            <TR>
              <TH>Month</TH>
              <TH className="text-right">Fell due</TH>
              <TH className="text-right">Came in</TH>
            </TR>
          </THead>
          <TBody>
            {months.map((m) => (
              <TR key={m.month}>
                <TD>{monthName(m.month)}</TD>
                <TD className="text-right">
                  <Money value={m.due} dash />
                </TD>
                <TD className="text-right">
                  <Money value={m.collected} dash />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      ) : (
        <div className="flex flex-1 flex-col px-5 pb-4 pt-6">
          <div className="relative ml-14 min-h-60 flex-1">
            {ticks.map((v) => (
              <div
                key={v}
                className={cn("absolute inset-x-0 border-t", v === 0 ? "border-border" : "border-border/60")}
                style={{ bottom: `${(v / top) * 100}%` }}
                aria-hidden
              >
                <span className="absolute -left-14 w-12 -translate-y-1/2 text-right text-xs tabular-nums text-muted-foreground">{label(v)}</span>
              </div>
            ))}
            <div className="absolute inset-0 flex" onPointerLeave={() => setHover(null)}>
              {months.map((m, i) => (
                <button
                  key={m.month}
                  type="button"
                  className={cn(
                    "relative flex h-full flex-1 items-end justify-center gap-[2px] rounded-t-md outline-none transition-colors",
                    hover === i && "bg-muted/60",
                    "focus-visible:ring-2 focus-visible:ring-primary/40",
                  )}
                  onPointerEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  aria-label={`${monthName(m.month)}: ${rupees(m.due)} fell due, ${rupees(m.collected)} came in`}
                >
                  {SERIES.map((s) => {
                    const v = m[s.key];
                    return (
                      <span
                        key={s.key}
                        className="w-3 rounded-t-[4px] sm:w-4"
                        style={{ height: v ? `max(2px, ${(v / top) * 100}%)` : 0, background: s.color }}
                        aria-hidden
                      />
                    );
                  })}
                </button>
              ))}
            </div>
            {shown && hover !== null && (
              <div
                className="pointer-events-none absolute top-1 z-10 min-w-44 rounded-lg border bg-popover px-3 py-2 text-sm shadow-lifted"
                style={hover < n / 2 ? { left: `calc(${((hover + 1) / n) * 100}% + 6px)` } : { right: `calc(${((n - hover) / n) * 100}% + 6px)` }}
                aria-hidden
              >
                <p className="text-xs text-muted-foreground">{monthName(shown.month)}</p>
                {SERIES.map((s) => (
                  <p key={s.key} className="mt-1 flex items-center gap-2">
                    <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />
                    <span className="font-semibold tabular-nums">{rupees(shown[s.key])}</span>
                    <span className="text-muted-foreground">{s.label.toLowerCase()}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
          <div className="ml-14 mt-2 flex" aria-hidden>
            {months.map((m) => (
              <span key={m.month} className="flex-1 text-center text-xs text-muted-foreground">
                {m.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

const monthName = (ym: string) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

// ---------------------------------------------------------------------------
// How late, by class, how it was paid
// ---------------------------------------------------------------------------

/** Overdue money by how long it has been owed, oldest at the bottom. */
function Ageing({ data }: { data: RecoveryView }) {
  const max = Math.max(1, ...data.ageing.map((a) => a.amount));
  const owed = data.ageing.reduce((s, a) => s + a.amount, 0);
  return (
    <Card>
      <CardTitle title="How late" description={owed ? `${rupees(owed)} overdue, by how long it has been owed.` : "Nothing is overdue."} />
      <ul className="space-y-4 px-5 py-5">
        {data.ageing.map((a) => (
          <li key={a.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{a.label}</span>
              <span className="font-semibold tabular-nums">{a.amount ? shortRupees(a.amount) : "–"}</span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-r-[4px] bg-muted/70">
              {a.amount > 0 && <div className="h-full rounded-r-[4px] bg-[var(--money-owed)]" style={{ width: `${(a.amount / max) * 100}%` }} />}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{a.students ? pluralize(a.students, "student") : "No one"}</p>
          </li>
        ))}
      </ul>
      {owed > 0 && (
        <div className="border-t px-5 py-3">
          <Link href="/fee-recovery/dues?status=overdue&minDays=60" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Late by over 60 days
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      )}
    </Card>
  );
}

function Classes({ data }: { data: RecoveryView }) {
  return (
    <Card className="overflow-hidden lg:col-span-2">
      <CardTitle title="By class" description="Open a class to see each student." />
      <Table>
        <THead>
          <TR>
            <TH>Class</TH>
            <TH className="hidden text-right sm:table-cell">Fell due</TH>
            <TH className="hidden text-right sm:table-cell">Came in</TH>
            <TH className="w-40">Collected</TH>
            <TH className="text-right">Behind</TH>
          </TR>
        </THead>
        <TBody>
          {data.classes.map((k) => (
            <TR key={k.class.id} className="group relative hover:bg-muted/40">
              <TD>
                <Link href={`/fee-recovery/dues?classId=${k.class.id}`} className="font-medium after:absolute after:inset-0 group-hover:underline">
                  {k.class.name}
                </Link>
                <p className="text-xs text-muted-foreground">{pluralize(k.students, "student")}</p>
              </TD>
              <TD className="hidden text-right sm:table-cell">
                <Money value={k.expected} dash />
              </TD>
              <TD className="hidden text-right sm:table-cell">
                <Money value={k.collected} dash />
              </TD>
              <TD>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[color-mix(in_oklch,var(--money-in)_16%,transparent)]">
                    <div className="h-full rounded-full bg-[var(--money-in)]" style={{ width: `${Math.min(100, k.rate)}%` }} />
                  </div>
                  <span className="w-12 text-right text-sm tabular-nums">{k.expected ? `${k.rate}%` : "–"}</span>
                </div>
              </TD>
              <TD className="text-right">
                {k.defaulters ? (
                  <Badge tone="danger" dot>
                    {k.defaulters}
                  </Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">None</span>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

function Modes({ data }: { data: RecoveryView }) {
  const total = data.modes.reduce((s, m) => s + m.amount, 0);
  const max = Math.max(1, ...data.modes.map((m) => m.amount));
  return (
    <Card>
      <CardTitle title="How it was paid" description="This year so far." />
      {data.modes.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <ul className="space-y-3 px-5 py-4">
          {data.modes.map((m) => (
            <li key={m.mode}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span>
                  <span className="font-medium">{PAYMENT_MODE_LABEL[m.mode]}</span>
                  <span className="text-muted-foreground"> · {pluralize(m.count, "receipt")}</span>
                </span>
                <span className="font-semibold tabular-nums">{shortRupees(m.amount)}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-r-[4px] bg-muted/70" title={`${Math.round((m.amount / total) * 100)}% of the money`}>
                <div className="h-full rounded-r-[4px] bg-[var(--money-in)]" style={{ width: `${(m.amount / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Reminders({ data }: { data: RecoveryView }) {
  const r = data.reminders;
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <BellRing className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold">{r.last30 ? `${pluralize(r.last30, "reminder")} in 30 days` : "No reminders in 30 days"}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {r.promised
              ? `${pluralize(r.promised, "family has", "families have")} promised a date to pay.`
              : "Reminders go out on their own before a due date and when a fee is overdue."}
          </p>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Who to call
// ---------------------------------------------------------------------------

function TopFamilies({ rows, today }: { rows: DuesRow[]; today: string }) {
  return (
    <Card className="overflow-hidden">
      <CardTitle title="Owing the most" description="Families to call first.">
        <Button asChild variant="outline" size="sm">
          <Link href="/fee-recovery/dues?status=overdue">
            Everyone behind
            <ArrowRight />
          </Link>
        </Button>
      </CardTitle>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">No one is behind. Every fee that has fallen due is paid.</p>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Student</TH>
              <TH className="hidden md:table-cell">Parent</TH>
              <TH className="text-right">Overdue</TH>
              <TH className="hidden sm:table-cell">Late by</TH>
              <TH className="hidden lg:table-cell">Last word</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.student.id} className="group relative hover:bg-muted/40">
                <TD>
                  <Link href={`/fees/students/${r.student.id}`} className="font-medium after:absolute after:inset-0 group-hover:underline">
                    {r.student.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {r.student.section} · {r.student.admissionNo}
                  </p>
                </TD>
                <TD className="hidden md:table-cell">
                  {r.guardian ? (
                    <>
                      <p className="text-sm">{r.guardian.name}</p>
                      {r.guardian.phone && (
                        <a
                          href={`tel:${r.guardian.phone}`}
                          className="relative z-10 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                        >
                          <Phone className="size-3" />
                          {r.guardian.phone}
                        </a>
                      )}
                    </>
                  ) : (
                    <span className="text-sm text-muted-foreground">No parent on record</span>
                  )}
                </TD>
                <TD className="text-right font-semibold">
                  <Money value={r.overdue} />
                  {r.fineOwed > 0 && <p className="text-xs font-normal text-muted-foreground">with {rupees(r.fineOwed)} fine</p>}
                </TD>
                <TD className="hidden sm:table-cell">
                  <span className="text-sm">{pluralize(r.daysOverdue, "day")}</span>
                  {r.oldestDue && <p className="text-xs text-muted-foreground">since {formatDate(r.oldestDue)}</p>}
                </TD>
                <TD className="hidden max-w-64 lg:table-cell">
                  <LastWord row={r} today={today} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

/** The latest call note or promise, else when they were last reminded. */
export function LastWord({ row, today }: { row: DuesRow; today: string }) {
  const f = row.followUp;
  if (f) {
    const broken = f.promisedOn !== null && f.promisedOn < today;
    return (
      <div className="min-w-0">
        {f.promisedOn && (
          <Badge tone={broken ? "warning" : "info"} className="mb-1">
            <CalendarClock className="size-3" />
            {broken ? `Promised ${formatDate(f.promisedOn)}, not paid` : `Will pay by ${formatDate(f.promisedOn)}`}
          </Badge>
        )}
        <p className="truncate text-sm text-muted-foreground" title={f.note}>
          {f.note}
        </p>
      </div>
    );
  }
  if (row.lastReminderAt) {
    const when = timeAgo(row.lastReminderAt);
    // "just now", "yesterday", "5 min ago"; a date reads "on 16 Dec 2026"
    const said = /^\d+ [A-Z]/.test(when) ? `on ${when}` : when.charAt(0).toLowerCase() + when.slice(1);
    return <span className="text-sm text-muted-foreground">Reminded {said}</span>;
  }
  return <span className="text-sm text-muted-foreground">Not reminded yet</span>;
}
