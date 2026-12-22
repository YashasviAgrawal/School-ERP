"use client";
import Link from "next/link";
import {
  AlarmClock,
  ArrowRight,
  CalendarCheck2,
  CalendarOff,
  CheckCircle2,
  Circle,
  History,
  ListChecks,
  MessageSquareText,
  Search,
  ShieldCheck,
  Sparkles,
  UserCog,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Badge, Card, PageHeader, Progress, cn, firstName, pluralize } from "@erp/ui";
import { RoadmapGrid, openShellSearch } from "@erp/ui/shell";
import type { AttendanceToday, Permission, RequestList, SetupChecklist } from "@erp/contracts";
import { attended } from "@/components/attendance/shared";
import { Status } from "@/components/status";
import { greeting } from "@/lib/format";
import { upcomingFor } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { RoleBadge } from "./bits";

const SHORTCUTS: { href: string; title: string; text: string; icon: LucideIcon; permission?: Permission }[] = [
  { href: "/team", title: "Team access", text: "Give staff a role, suspend access, sign out a lost phone.", icon: UserCog, permission: "roles.manage" },
  { href: "/roles", title: "Roles & permissions", text: "Choose what each role can see and do.", icon: ShieldCheck, permission: "roles.manage" },
  { href: "/audit", title: "Audit log", text: "Every sensitive change, who made it and when.", icon: History, permission: "audit.view" },
  { href: "/account", title: "My account", text: "Your password and the devices you're signed in on.", icon: UserRound },
];

export function Dashboard() {
  const { me, can } = useSession();
  if (!me) return null;
  const shortcuts = SHORTCUTS.filter((s) => !s.permission || can(s.permission));
  const upcoming = upcomingFor(can, me.modules);
  const manager = can("roles.manage");

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={me.school.name}
        title={`${greeting()}, ${firstName(me.user.name)}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            You&apos;re signed in as <RoleBadge name={me.role.name} color={me.role.color} />
          </span>
        }
      />

      <FindSomeone />

      {(can("attendance.view") || can("attendance.mark")) && me.modules.includes("attendance") && <TodayAttendance />}

      {can("requests.handle") && me.modules.includes("requests") && <PendingRequests />}

      {(can("academics.manage") || can("settings.manage")) && <SetupChecklistCard />}

      <section className="brand-gradient relative overflow-hidden rounded-2xl p-6 shadow-lifted sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">
              <Sparkles className="size-3.5" /> {manager ? "Team and access" : "Your access"}
            </div>
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{manager ? "Decide who can do what" : "Your panel, set to your role"}</h2>
            <p className="mt-1 text-sm leading-relaxed opacity-90">
              {manager
                ? "Give your office staff their roles, adjust what each role can see, and follow every change in the audit log."
                : "You see the pages your role allows. If something you need is missing, ask your school admin."}
            </p>
          </div>
          <Link
            href={manager ? "/team" : "/account"}
            className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg bg-white px-4 text-sm font-semibold text-[color-mix(in_oklch,var(--brand)_80%,black)] shadow-soft transition hover:bg-white/90 sm:self-auto"
          >
            {manager ? "Set up team access" : "My account"} <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shortcuts.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="group flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lifted"
          >
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <s.icon className="size-[18px]" />
            </div>
            <div>
              <div className="flex items-center gap-1 font-medium">
                {s.title} <ArrowRight className="size-3.5 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">{s.text}</p>
            </div>
          </Link>
        ))}
      </section>

      {can("settings.manage") && <Status />}

      {upcoming.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Coming to this panel</h2>
            <p className="text-sm text-muted-foreground">Each card opens the page it will fill, with what it will do.</p>
          </div>
          <RoadmapGrid items={upcoming} renderLink={(item, body) => <Link href={item.href!}>{body}</Link>} />
        </section>
      )}
    </div>
  );
}

/** Requests from parents waiting for an answer, with how many are past the school's reminder. */
/** The design's "search by name, admission number or mobile": opens the search box (Ctrl/⌘ K), which looks people up as you type. */
function FindSomeone() {
  const { can } = useSession();
  const who = [can("students.view") && "student", can("guardians.view") && "parent", can("staff.view") && "staff member"].filter(Boolean) as string[];
  if (who.length === 0) return null;
  const list = who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} or ${who.at(-1)}`;
  return (
    <button
      type="button"
      onClick={openShellSearch}
      className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3.5 text-left shadow-soft transition hover:border-primary/40 hover:shadow-lifted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Search className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">Find a {list}</span>
        <span className="block truncate text-[13px] text-muted-foreground">By name, admission number or mobile number</span>
      </span>
      <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline">Ctrl K</kbd>
    </button>
  );
}

/** The design's "today's attendance %": the whole school at a glance, with the registers still to mark. */
function TodayAttendance() {
  const { data } = useApi<AttendanceToday>("/attendance/today");
  if (!data || data.sections.length === 0) return null;
  const t = data.totals;
  // registers to mark: open sections with students, as the attendance page counts them
  const open = data.sections.filter((s) => s.state === "open" && (s.marked || s.counts.total > 0));
  const pct = attended(t);
  const toMark = open.filter((s) => !s.marked).length;
  if (open.length === 0) {
    const reason = data.sections.find((s) => s.reason)?.reason;
    return (
      <Link
        href="/attendance"
        className="group flex items-center gap-4 rounded-xl border bg-card p-4 shadow-soft transition hover:border-primary/30 hover:shadow-lifted"
      >
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <CalendarOff className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">No school today</div>
          <p className="text-sm text-muted-foreground">{reason ?? "No register to mark today."}</p>
        </div>
        <ArrowRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
      </Link>
    );
  }
  return (
    <Link
      href="/attendance"
      className="group grid gap-4 rounded-xl border bg-card p-4 shadow-soft transition hover:border-primary/30 hover:shadow-lifted sm:grid-cols-[auto_1fr_auto] sm:items-center"
    >
      <div className="flex items-center gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <CalendarCheck2 className="size-5" />
        </div>
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">In school today</div>
          {pct === null ? (
            <div className="pt-1 text-sm font-medium text-muted-foreground">Not marked yet</div>
          ) : (
            <div className="text-2xl font-semibold tabular-nums">{pct}%</div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm sm:border-l sm:pl-6">
        <Figure label="Registers marked" value={`${open.length - toMark} of ${open.length}`} tone={toMark ? "warning" : "success"} />
        <Figure label="Absent" value={String(t.absent)} tone={t.absent ? "danger" : undefined} />
        <Figure label="Late or on leave" value={String(t.late + t.leave)} />
      </div>
      <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
        {toMark ? `${pluralize(toMark, "register")} to mark` : "Open attendance"} <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" | "danger" }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          "font-semibold tabular-nums",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-danger",
        )}
      >
        {value}
      </div>
    </div>
  );
}

/** The design's set-up checklist, with a progress bar; required steps come before parents and teachers are invited. Gone once every step is done. */
function SetupChecklistCard() {
  const { can } = useSession();
  const { data } = useApi<SetupChecklist>("/school/setup");
  if (!data || data.done === data.total) return null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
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
        <div className="w-full sm:w-56">
          <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
            <span>
              {data.done} of {data.total} done
            </span>
            <span>{Math.round((data.done / data.total) * 100)}%</span>
          </div>
          <Progress value={(data.done / data.total) * 100} />
        </div>
      </div>
      <ol className="mt-5 divide-y rounded-lg border">
        {data.steps.map((s, i) => (
          <li key={s.key} className={cn("flex items-start gap-3 px-4 py-3", s.done && "bg-muted/30")}>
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
              <Link href={s.href} className="inline-flex shrink-0 items-center gap-1 self-center text-sm font-medium text-primary hover:underline">
                Open <ArrowRight className="size-3.5" />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function PendingRequests() {
  const { data } = useApi<RequestList>("/requests", { status: "open", limit: 1 });
  if (!data) return null;
  const { open, overdue } = data.counts;
  return (
    <Link
      href="/requests"
      className="group flex items-center gap-4 rounded-xl border bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lifted"
    >
      <div
        className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", open ? "bg-warning-soft text-warning" : "bg-success-soft text-success")}
      >
        <MessageSquareText className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{open ? `${pluralize(open, "parent request")} waiting for an answer` : "No parent requests waiting"}</div>
        <p className="text-sm text-muted-foreground">
          {open ? "Leave, meetings, questions, certificates and corrections, oldest first." : "Leave applications and other requests from the app appear here."}
        </p>
      </div>
      {overdue > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger">
          <AlarmClock className="size-3.5" /> {overdue} past the reminder
        </span>
      )}
      <ArrowRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
    </Link>
  );
}
