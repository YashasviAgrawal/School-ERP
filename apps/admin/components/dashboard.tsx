"use client";
import Link from "next/link";
import { AlarmClock, ArrowRight, History, MessageSquareText, Search, ShieldCheck, Sparkles, UserCog, UserRound, type LucideIcon } from "lucide-react";
import { PageHeader, cn, firstName, pluralize } from "@erp/ui";
import { RoadmapGrid, openShellSearch } from "@erp/ui/shell";
import type { Permission, RequestList } from "@erp/contracts";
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

      {can("requests.handle") && me.modules.includes("requests") && <PendingRequests />}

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
