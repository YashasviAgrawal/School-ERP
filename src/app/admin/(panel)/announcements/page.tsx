import Link from "next/link";
import { CalendarClock, Eye, ListChecks, Megaphone, Plus, Undo2 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { canAnnounce, sentList } from "@/server/modules/announcements/service";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExportButton } from "@/components/common/bulk";
import { SentList, mainCounts } from "@/components/announcements/sent-list";
import { cn, percent } from "@/lib/utils";

export const metadata = { title: "Announcements" };

const TABS = [
  { key: "sent", label: "Sent", icon: Megaphone },
  { key: "scheduled", label: "Scheduled", icon: CalendarClock },
  { key: "withdrawn", label: "Withdrawn", icon: Undo2 },
] as const;

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ tab?: string; mine?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("announcements")) return <ModuleOff name="Announcements" />;
  if (!canAnnounce(ctx.perms)) return <NoAccess what="announcements" />;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "sent";
  const mine = sp.mine === "1";
  const rows = await withAdmin((tx) => sentList(tx, ctx.school.id, { userId: ctx.user.id, perms: ctx.perms }, { mine }, 200));
  const by = { sent: rows.filter((r) => r.status === "sent"), scheduled: rows.filter((r) => r.status === "scheduled"), withdrawn: rows.filter((r) => r.status === "withdrawn") };
  const shown = by[tab];

  // how notices are landing, over the last 30 days
  const since = new Date().getTime() - 30 * 86_400_000;
  const recent = by.sent.filter((r) => new Date(r.at).getTime() >= since);
  const totals = recent.reduce((a, r) => {
    const c = mainCounts(r.counts);
    return { total: a.total + c.total, read: a.read + c.read };
  }, { total: 0, read: 0 });
  const waitingAck = by.sent.filter((r) => r.needsAck).reduce((n, r) => n + (r.counts.family.total - r.counts.family.acked), 0);
  const href = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ tab: tab === "sent" ? undefined : tab, mine: mine ? "1" : undefined, ...extra }).filter(([, v]) => v) as [string, string][]);
    const s = q.toString();
    return `/admin/announcements${s ? `?${s}` : ""}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Communication"
        title="Announcements"
        description="Notices to the whole school, classes or chosen families. Parents get them in the app, with a push alert; urgent ones can also go by SMS."
        actions={
          <>
            <ExportButton href={href({}).replace("/admin/announcements", "/admin/announcements/export")} />
            <Button asChild>
              <Link href="/admin/announcements/new">
                <Plus /> New notice
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Sent in the last 30 days" value={recent.length} icon={Megaphone} />
        <StatCard label="Read rate" value={totals.total ? `${percent(totals.read, totals.total)}%` : "–"} icon={Eye} tone="success" hint="Of everyone they reached" />
        <StatCard label="Waiting to go out" value={by.scheduled.length} icon={CalendarClock} tone="info" />
        <StatCard label="Acknowledgements due" value={waitingAck} icon={ListChecks} tone={waitingAck ? "warning" : "success"} hint="Parents yet to tap Acknowledge" />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key === "sent" ? undefined : t.key })}
              className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition hover:text-foreground", tab === t.key && "bg-card text-foreground shadow-soft")}
            >
              <t.icon className="size-4" /> {t.label}
              <span className="rounded-full bg-muted-foreground/10 px-1.5 text-[11px] tabular-nums">{by[t.key].length}</span>
            </Link>
          ))}
        </nav>
        <Link href={href({ mine: mine ? "" : "1" })} className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition", mine ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted")}>
          Only mine
        </Link>
      </div>

      {shown.length ? (
        <SentList rows={shown} hrefFor={(id) => `/admin/announcements/${id}`} timeZone={ctx.school.timeZone} />
      ) : (
        <EmptyState
          icon={tab === "scheduled" ? CalendarClock : tab === "withdrawn" ? Undo2 : Megaphone}
          title={tab === "scheduled" ? "Nothing scheduled" : tab === "withdrawn" ? "Nothing withdrawn" : "No notices yet"}
          description={tab === "sent" ? "Send the first notice: a holiday, a PTM, a change of timing. Parents get it on their phone straight away." : undefined}
          action={
            tab !== "withdrawn" && (
              <Button asChild>
                <Link href="/admin/announcements/new">
                  <Plus /> New notice
                </Link>
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
