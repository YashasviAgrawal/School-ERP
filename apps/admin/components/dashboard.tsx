"use client";
import * as React from "react";
import Link from "next/link";
import {
  AlarmClock,
  ArrowRight,
  Award,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  FilePenLine,
  GraduationCap,
  IndianRupee,
  ListChecks,
  Megaphone,
  MessageSquareText,
  Search,
  UserPlus,
  UserRoundX,
  type LucideIcon,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Progress,
  SeedDevice,
  Skeleton,
  StatCard,
  StatRow,
  cn,
  firstName,
  pluralize,
} from "@erp/ui";
import { openShellSearch } from "@erp/ui/shell";
import { PAYMENT_MODE_LABEL, REQUEST_KIND_INFO, rupees, type CalendarKind, type DashboardView, type Permission, type SetupChecklist } from "@erp/contracts";
import { ErrorState } from "@/components/page-state";
import { Status } from "@/components/status";
import { formatTime, greeting, timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

// The principal's first screen (docs/simple-panel.md), laid out as the
// design walkthrough shows it: one main action at the top right (Collect
// fee), four figures on one card with attendance in lime, what needs the
// person today with the one button that deals with each, this month's fees
// on the deep green card, collections by day, the latest payments, the next
// few dates and the latest announcements.

const QUICK: { href: string; label: string; icon: LucideIcon; permission: Permission }[] = [
  { href: "/students/new", label: "Add a student", icon: UserPlus, permission: "students.manage" },
  { href: "/fees", label: "Collect a fee", icon: IndianRupee, permission: "fees.collect" },
  { href: "/attendance", label: "Mark attendance", icon: ClipboardCheck, permission: "attendance.mark" },
  { href: "/notices/new", label: "Send an announcement", icon: Megaphone, permission: "notices.send_school" },
  { href: "/certificates", label: "Issue a certificate", icon: Award, permission: "certificates.issue" },
  { href: "/cover", label: "Cover for a teacher", icon: UserRoundX, permission: "timetable.substitute" },
  { href: "/staff/new", label: "Add a teacher", icon: GraduationCap, permission: "staff.manage" },
];

const KIND_LABEL: Record<CalendarKind, string> = { holiday: "Holiday", event: "Event", ptm: "Parent-teacher meeting", exam: "Exam", test: "Class test" };
const KIND_DOT: Record<CalendarKind, string> = {
  holiday: "bg-muted-foreground",
  event: "bg-primary",
  ptm: "bg-warning",
  exam: "bg-primary-ink",
  test: "bg-foreground/40",
};

const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
const part = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { ...o, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export function Dashboard() {
  const { me, can } = useSession();
  const { data, error, loading, reload } = useApi<DashboardView>(me ? "/dashboard" : null);
  if (!me) return null;
  const quick = QUICK.filter((q) => can(q.permission));

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-h3">
            {greeting()}, {firstName(me.user.name)}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data ? longDate(data.today) : me.school.name}
            {data && (data.day.kind === "school" ? ". Here is how the school is doing today." : `. No school today: ${data.day.reason}.`)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FindSomeone />
          {/* the one main action of the screen */}
          {can("fees.collect") && (
            <Button asChild variant="accent">
              <Link href="/fees">
                <IndianRupee /> Collect fee
              </Link>
            </Button>
          )}
        </div>
      </header>

      {(can("academics.manage") || can("settings.manage")) && <SetupChecklistCard />}

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data || loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          <Tiles d={data} />
          <div className="grid gap-5 xl:grid-cols-3">
            <div className="min-w-0 space-y-5 xl:col-span-2">
              <Attention d={data} />
              {data.fees && data.fees.days.length > 1 && <FeeBars d={data} />}
              {data.attendance && data.attendance.week.length > 1 && <WeekBars d={data} />}
              {data.requests && data.requests.latest.length > 0 && <LatestRequests d={data} />}
            </div>
            <div className="min-w-0 space-y-5">
              {data.recovery && (data.recovery.monthDue > 0 || data.recovery.expected > 0) && <FeeMonth d={data} />}
              {data.fees && <LatestPayments d={data} />}
              {quick.length > 0 && <QuickActions items={quick} />}
              {data.comingUp && <ComingUp d={data} />}
              {data.notices && <LatestNotices d={data} />}
            </div>
          </div>
        </>
      )}

      {can("settings.manage") && <Status />}
    </div>
  );
}

/** The search box, made big enough to notice: name, admission number or mobile (Ctrl/⌘ K anywhere). */
function FindSomeone() {
  const { can } = useSession();
  const who = [can("students.view") && "student", can("guardians.view") && "parent", can("staff.view") && "teacher"].filter(Boolean) as string[];
  if (who.length === 0) return null;
  const list = who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} or ${who.at(-1)}`;
  return (
    <button
      type="button"
      onClick={openShellSearch}
      className="flex h-11 w-full items-center gap-2.5 rounded-full bg-card pl-4 pr-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground sm:w-80"
    >
      <Search className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">Find a {list}</span>
      <kbd className="hidden rounded-md bg-muted px-1.5 py-0.5 font-sans text-[11px] sm:inline">Ctrl K</kbd>
    </button>
  );
}

function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the dashboard" className="space-y-5">
      <Skeleton className="h-32 rounded-[20px]" />
      <div className="grid gap-5 xl:grid-cols-3">
        <Skeleton className="h-72 rounded-[20px] xl:col-span-2" />
        <Skeleton className="h-72 rounded-[20px]" />
      </div>
    </div>
  );
}

/** One figure in the row of four: the whole tile opens the page behind it. */
function Tile({ href, label, value, sub, accent }: { href: string; label: string; value: string; sub: React.ReactNode; accent?: boolean }) {
  return (
    <Link href={href} className="group block min-w-0 rounded-xl transition-opacity hover:opacity-90">
      <StatCard label={label} value={value} hint={sub} accent={accent} className="h-full" />
    </Link>
  );
}

/** Four figures on one white card: attendance in lime, then registers, money in today, and money still to come. */
function Tiles({ d }: { d: DashboardView }) {
  const a = d.attendance;
  const tiles: React.ReactNode[] = [];
  if (a) {
    const closed = d.day.kind !== "school" || a.sections === 0;
    tiles.push(
      <Tile
        key="att"
        accent
        href="/attendance"
        label="Present today"
        value={closed ? "No school" : a.percent === null ? "Not marked" : `${Math.round(a.percent)}%`}
        sub={
          closed
            ? (d.day.reason ?? "No register to mark today")
            : a.percent === null
              ? "No register marked yet"
              : `${a.present + a.late} present, ${a.absent} absent${a.leave ? `, ${a.leave} on leave` : ""}`
        }
      />,
    );
    if (!closed)
      tiles.push(
        <Tile
          key="reg"
          href="/attendance"
          label="Registers marked"
          value={`${a.marked} of ${a.sections}`}
          sub={a.sections > a.marked ? `${a.sections - a.marked} still to mark` : "All marked"}
        />,
      );
  }
  if (d.fees)
    tiles.push(
      <Tile
        key="fees"
        href="/fees/receipts"
        label="Collected today"
        value={rupees(d.fees.today)}
        sub={`${pluralize(d.fees.receiptsToday, "receipt")} · ${rupees(d.fees.month)} this month`}
      />,
    );
  if (d.recovery)
    tiles.push(
      <Tile
        key="owed"
        href="/fee-recovery/dues"
        label="Still to collect"
        value={rupees(d.recovery.outstanding)}
        sub={d.recovery.defaulters ? `${pluralize(d.recovery.defaulters, "family", "families")} overdue` : "Nobody overdue"}
      />,
    );
  if (d.students && tiles.length < 4)
    tiles.push(
      <Tile
        key="students"
        href="/students"
        label="Students"
        value={d.students.total.toLocaleString("en-IN")}
        sub={`${pluralize(d.students.classes, "class", "classes")} · ${pluralize(d.students.sections, "section")}`}
      />,
    );
  if (d.staff && tiles.length < 4) {
    const away = d.staff.away?.length ?? 0;
    tiles.push(
      <Tile
        key="staff"
        href="/staff"
        label="Teachers"
        value={String(d.staff.teachers)}
        sub={`${d.staff.total} staff in all${d.staff.away ? ` · ${away ? `${away} away today` : "none away"}` : ""}`}
      />,
    );
  }
  if (tiles.length === 0) return null;
  return <StatRow className={cn(tiles.length === 3 && "lg:grid-cols-3")}>{tiles}</StatRow>;
}

type Todo = { key: string; href: string; icon: LucideIcon; text: string; detail?: string; action: string };

/** What is waiting for someone, each with the one button that deals with it. */
function Attention({ d }: { d: DashboardView }) {
  const todo: Todo[] = [];
  const a = d.attendance;
  if (a && d.day.kind === "school" && a.sections > a.marked) {
    const left = a.sections - a.marked;
    todo.push({
      key: "registers",
      href: "/attendance",
      icon: ClipboardCheck,
      text: `${pluralize(left, "register")} not marked yet`,
      detail: a.waiting.map((w) => w.label).join(", ") + (left > a.waiting.length ? ` and ${left - a.waiting.length} more` : ""),
      action: "Open registers",
    });
  }
  if (d.recovery && d.recovery.defaulters > 0)
    todo.push({
      key: "fees",
      href: "/fee-recovery/dues",
      icon: IndianRupee,
      text: `${pluralize(d.recovery.defaulters, "family", "families")} past the due date`,
      detail: `${rupees(d.recovery.outstanding)} still to collect`,
      action: "Send reminder",
    });
  for (const t of d.staff?.away ?? [])
    if (t.covered < t.periods)
      todo.push({
        key: `away-${t.name}`,
        href: "/cover",
        icon: UserRoundX,
        text: `${t.name} is away today`,
        detail: `${t.periods - t.covered} of ${pluralize(t.periods, "period")} still need a teacher`,
        action: "Choose a teacher",
      });
  const r = d.requests;
  if (r && r.open > 0)
    todo.push({
      key: "requests",
      href: "/requests",
      icon: MessageSquareText,
      text: `${pluralize(r.open, "parent request")} waiting for an answer`,
      detail: r.overdue ? `${r.overdue} past the school's reminder time` : "Leave, meetings, questions, certificates and corrections",
      action: "Review requests",
    });
  if (d.notices && d.notices.drafts > 0)
    todo.push({
      key: "drafts",
      href: "/notices",
      icon: FilePenLine,
      text: `${pluralize(d.notices.drafts, "announcement")} saved but not sent`,
      detail: "Open it to send it, or delete it",
      action: "Open drafts",
    });

  return (
    <Card>
      <CardHeader className="items-center">
        <CardTitle>Needs you today</CardTitle>
        {todo.length > 0 && <Badge tone="count">{todo.length}</Badge>}
      </CardHeader>
      <CardContent>
        {todo.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl bg-primary-soft px-4 py-3.5 text-sm text-primary-soft-foreground">
            <CheckCircle2 className="size-5 shrink-0" />
            <span>
              <span className="font-semibold">All caught up.</span> Nothing is waiting for you right now.
            </span>
          </div>
        ) : (
          <ul className="divide-y">
            {todo.map((t) => (
              <li key={t.key} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
                  <t.icon className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{t.text}</span>
                  {t.detail && <span className="block truncate text-[13px] text-muted-foreground">{t.detail}</span>}
                </span>
                <Button asChild variant="outline" size="sm" className="shrink-0">
                  <Link href={t.href}>{t.action}</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * This month's fees on the deep green card: how much of what falls due this
 * month has come in, with the lime bar and the brand's seed in the corner.
 */
function FeeMonth({ d }: { d: DashboardView }) {
  const r = d.recovery!;
  // this month's dues; in a month with nothing due, the year so far
  const month = r.monthDue > 0;
  const due = month ? r.monthDue : r.expected;
  const got = month ? r.monthCollected : r.collected;
  const pctIn = Math.min(100, Math.round((got / due) * 100));
  const title = month ? `${r.month} fees` : "Fees due so far this year";
  return (
    <section className="relative overflow-hidden rounded-[20px] bg-[#14532d] p-6 text-white dark:bg-[#0e3b20]">
      <SeedDevice className="-right-10 -top-8 h-[140%] opacity-90" />
      <div className="relative max-w-[70%]">
        <p className="text-caption text-white/75">{title}</p>
        <p className="mt-1 text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{pctIn}%</p>
        <p className="mt-2 text-sm text-white/80">
          {rupees(got)} of {rupees(due)} collected
        </p>
      </div>
      <div
        className="relative mt-5 h-2 overflow-hidden rounded-full bg-white/20"
        role="progressbar"
        aria-valuenow={pctIn}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${title}: collected`}
      >
        <div className="h-full rounded-full bg-[#9dd32a]" style={{ width: `${pctIn}%` }} />
      </div>
      <Link
        href="/fee-recovery/dues"
        className="relative mt-5 inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-[#0a0a0a] transition-opacity hover:opacity-90"
      >
        See who is due <ArrowRight className="size-3.5" />
      </Link>
    </section>
  );
}

/**
 * Fees received each of the last school days, as deep green bars with today
 * in lime. One series, so no legend; each bar's figure shows on hover or
 * focus and the list under it reads every day out to a screen reader.
 */
function FeeBars({ d }: { d: DashboardView }) {
  const days = d.fees!.days;
  const max = Math.max(...days.map((x) => x.amount), 1);
  const total = days.reduce((n, x) => n + x.amount, 0);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Fee collection by day</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {rupees(total)} in the last {pluralize(days.length, "school day")}
          </p>
        </div>
        <Link href="/fees/receipts" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          Receipts <ArrowRight className="size-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        <div aria-hidden className="flex h-44 items-end gap-2 pt-5 sm:gap-3">
          {days.map((x) => {
            const today = x.date === d.today;
            return (
              <div key={x.date} className="group relative flex h-full flex-1 flex-col items-center justify-end gap-2">
                <div className="flex w-full max-w-10 flex-1 items-end">
                  <div
                    className={cn(
                      "relative w-full rounded-t-[4px] transition-colors",
                      today ? "bg-primary" : "bg-primary-ink group-hover:bg-primary-ink-strong",
                    )}
                    style={{ height: `${Math.max((x.amount / max) * 100, x.amount ? 3 : 1)}%` }}
                  >
                    <span
                      className={cn(
                        "absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] tabular-nums transition-opacity",
                        today ? "font-semibold text-foreground" : "text-muted-foreground opacity-0 group-hover:opacity-100",
                      )}
                    >
                      {short(x.amount)}
                    </span>
                  </div>
                </div>
                <span className={cn("text-xs", today ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {today ? "Today" : part(x.date, { day: "numeric" })}
                </span>
              </div>
            );
          })}
        </div>
        <ul className="sr-only">
          {days.map((x) => (
            <li key={x.date}>
              {longDate(x.date)}: {rupees(x.amount)}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** ₹83,800 as "₹83.8k" over a bar; the exact sum is in the list for screen readers and on the receipts page. */
function short(n: number) {
  if (n === 0) return "₹0";
  if (n >= 100000) return `₹${(n / 100000).toFixed(n >= 1000000 ? 0 : 1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return `₹${n}`;
}

/** The newest receipts: who paid, for which class and how, the sum and the time. */
function LatestPayments({ d }: { d: DashboardView }) {
  const items = d.fees!.latest;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Latest payments</CardTitle>
        <Link href="/fees/receipts" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          See all fees <ArrowRight className="size-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet this year. Receipts from the counter and online show here.</p>
        ) : (
          <ul className="divide-y">
            {items.map((x) => (
              <li key={x.id}>
                <Link href={`/fees/students/${x.student.id}`} className="flex items-center gap-3 py-3 transition-opacity first:pt-0 hover:opacity-80">
                  <Avatar name={x.student.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{x.student.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {x.student.section ? `${x.student.section} · ` : ""}
                      {PAYMENT_MODE_LABEL[x.mode]}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-mono text-sm font-medium tabular-nums">{rupees(x.amount)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {x.paidOn === d.today ? formatTime(x.createdAt) : part(x.paidOn, { day: "numeric", month: "short" })}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The last few school days as bars (0 to 100%), today in the lime. One
 * series, so no legend; today's figure is written on, the rest show on
 * hover or focus, and the list under it reads every day out to a screen reader.
 */
function WeekBars({ d }: { d: DashboardView }) {
  const week = d.attendance!.week;
  const marked = week.filter((x) => x.percent !== null);
  const avg = marked.length ? Math.round((marked.reduce((n, x) => n + x.percent!, 0) / marked.length) * 10) / 10 : null;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Attendance this week</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {avg === null ? "No register marked on these days yet." : `${avg}% on average over the last ${pluralize(week.length, "school day")}.`}
          </p>
        </div>
        <Link href="/reports/attendance" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          Monthly report <ArrowRight className="size-3.5" />
        </Link>
      </CardHeader>
      <CardContent>
        <div aria-hidden className="flex h-40 items-end gap-2 sm:gap-4">
          {week.map((x) => {
            const today = x.date === d.today;
            return (
              <div key={x.date} className="group relative flex h-full flex-1 flex-col items-center justify-end gap-2">
                <span
                  className={cn(
                    "text-xs font-semibold tabular-nums transition-opacity",
                    today ? "text-foreground" : "text-muted-foreground opacity-0 group-hover:opacity-100",
                  )}
                >
                  {x.percent === null ? "–" : `${x.percent}%`}
                </span>
                <div className="relative flex w-full max-w-12 flex-1 items-end">
                  {x.percent === null ? (
                    <div className="h-1.5 w-full rounded-[4px] bg-muted" />
                  ) : (
                    <div
                      className={cn(
                        "w-full rounded-t-[4px] transition-colors",
                        today ? "bg-primary" : "bg-primary-ink group-hover:bg-primary-ink-strong dark:bg-foreground/25",
                      )}
                      style={{ height: `${Math.max(x.percent, 2)}%` }}
                    />
                  )}
                </div>
                <span className={cn("text-xs", today ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {today ? "Today" : part(x.date, { weekday: "short" })}
                </span>
              </div>
            );
          })}
        </div>
        <ul className="sr-only">
          {week.map((x) => (
            <li key={x.date}>
              {longDate(x.date)}: {x.percent === null ? "not marked" : `${x.percent}% in school`}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function LatestRequests({ d }: { d: DashboardView }) {
  const r = d.requests!;
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Parent requests</h2>
        <Link href="/requests" className="inline-flex items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          See all {r.open} <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <ul className="mt-3 divide-y">
        {r.latest.map((x) => (
          <li key={x.id}>
            <Link href={`/requests?open=${x.id}`} className="flex items-start gap-3 py-3 transition hover:opacity-80">
              <Avatar name={x.student} size={40} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm font-semibold">{REQUEST_KIND_INFO[x.kind].label}</span>
                  <span className="text-xs text-muted-foreground">
                    {x.student} · {x.section}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                  {x.raisedBy}: {x.details}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <AlarmClock className="size-3.5" /> {timeAgo(x.raisedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function QuickActions({ items }: { items: typeof QUICK }) {
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Do it now</h2>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {items.map((q) => (
          <Link
            key={q.href}
            href={q.href}
            className="group flex min-w-0 items-center gap-2 rounded-xl bg-muted p-2.5 text-[13px] font-semibold leading-tight transition-colors hover:bg-primary-soft hover:text-primary-soft-foreground"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-foreground">
              <q.icon className="size-4" />
            </span>
            <span className="min-w-0 hyphens-auto break-words">{q.label}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

function ComingUp({ d }: { d: DashboardView }) {
  const items = d.comingUp!;
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Coming up</h2>
        <Link href="/calendar" className="inline-flex items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          Calendar <ArrowRight className="size-3.5" />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays className="size-4" /> Nothing on the calendar in the next three weeks.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((e) => (
            <li key={e.key} className="flex items-center gap-3">
              <span
                className={cn(
                  "flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5",
                  e.startsOn <= d.today ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wide">{part(e.startsOn, { month: "short" })}</span>
                <span className="text-lg font-semibold leading-tight tabular-nums">{part(e.startsOn, { day: "numeric" })}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{e.title}</span>
                <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                  <span className={cn("size-1.5 shrink-0 rounded-full", KIND_DOT[e.kind])} />
                  {KIND_LABEL[e.kind]}
                  {e.endsOn !== e.startsOn && ` · till ${part(e.endsOn, { day: "numeric", month: "short" })}`}
                  {e.appliesTo && e.appliesTo !== "Whole school" && ` · ${e.appliesTo}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LatestNotices({ d }: { d: DashboardView }) {
  const n = d.notices!;
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Announcements</h2>
        <Link href="/notices/new" className="inline-flex items-center gap-1 text-sm font-medium text-primary-ink hover:underline">
          Send one <ArrowRight className="size-3.5" />
        </Link>
      </div>
      {n.latest.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Nothing sent yet. Announcements reach parents and teachers in the app.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {n.latest.map((x) => (
            <li key={x.id}>
              <Link href={`/notices/${x.id}`} className="block rounded-xl bg-muted px-3.5 py-3 transition-colors hover:bg-border/60">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{x.title}</span>
                  {x.urgent && <Badge tone="danger">Urgent</Badge>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {x.audience}
                  {x.sentAt && ` · ${timeAgo(x.sentAt)}`}
                </span>
                {x.total > 0 && (
                  <span className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    <Progress value={(x.read / x.total) * 100} className="h-1.5 flex-1 bg-card" />
                    <span className="tabular-nums">
                      {x.read} of {x.total} read
                    </span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {n.scheduled > 0 && <p className="mt-3 text-xs text-muted-foreground">{pluralize(n.scheduled, "announcement")} will go out at the time set.</p>}
    </Card>
  );
}

/** The design's set-up checklist, with a progress bar; required steps come before parents and teachers are invited. Gone once every step is done. */
function SetupChecklistCard() {
  const { can } = useSession();
  const { data } = useApi<SetupChecklist>("/school/setup");
  const [open, setOpen] = React.useState<boolean | null>(null);
  if (!data || data.done === data.total) return null;
  // open while a required step is left; after that one line, opened on request
  const shown = open ?? data.requiredLeft > 0;
  const next = data.steps.find((s) => !s.done);
  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
            <ListChecks className="size-5" />
          </div>
          <div>
            <h2 className="font-semibold">Getting the school ready</h2>
            <p className="text-sm text-muted-foreground">
              {data.requiredLeft
                ? `${pluralize(data.requiredLeft, "required step")} left before parents and teachers are invited.`
                : "The required steps are done. The rest make the apps complete."}
            </p>
          </div>
        </div>
        <div className="w-full sm:w-48">
          <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
            <span>
              {data.done} of {data.total} done
            </span>
            <span>{Math.round((data.done / data.total) * 100)}%</span>
          </div>
          <Progress value={(data.done / data.total) * 100} />
        </div>
        <Button variant="secondary" size="sm" className="shrink-0 self-start sm:self-auto" aria-expanded={shown} onClick={() => setOpen(!shown)}>
          {shown ? "Hide the steps" : "Show the steps"}
          <ChevronDown className={cn("size-4 transition", shown && "rotate-180")} />
        </Button>
      </div>
      {!shown && next && (
        <p className="mt-3 text-sm text-muted-foreground">
          Next: <span className="font-medium text-foreground">{next.label}</span>
        </p>
      )}
      {shown && (
        <ol className="mt-5 divide-y overflow-hidden rounded-xl bg-muted/50">
          {data.steps.map((s, i) => (
            <li key={s.key} className="flex items-start gap-3 px-4 py-3">
              {s.done ? (
                <CheckCircle2 aria-label="Done" className="mt-0.5 size-5 shrink-0 text-success" />
              ) : (
                <Circle aria-label="To do" className="mt-0.5 size-5 shrink-0 text-muted-foreground/60" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("text-sm font-medium", s.done && "text-muted-foreground")}>
                    {i + 1}. {s.label}
                  </span>
                  {s.required && !s.done && <Badge tone="warning">Required</Badge>}
                </div>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{s.detail}</p>
              </div>
              {!s.done && s.href && (!s.permission || can(s.permission as Permission)) && (
                <Link href={s.href} className="inline-flex shrink-0 items-center gap-1 self-center text-sm font-medium text-primary-ink hover:underline">
                  Open <ArrowRight className="size-3.5" />
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
