import Link from "next/link";
import { CalendarDays, CalendarRange, CalendarX2, LayoutGrid, List, PartyPopper, Settings2 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { CALENDAR_TYPES, dayKinds, listEvents, sessionDayCounts, type CalendarType } from "@/server/core/calendar";
import { structureOverview } from "@/server/core/academics/structure";
import { getSettings } from "@/server/core/settings";
import { AdminCalendar, AdminCalendarList } from "@/components/calendar/admin-calendar";
import { TYPE_STYLE } from "@/components/calendar/styles";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { ExportButton } from "@/components/common/bulk";
import { isMonth, monthBounds, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Academic calendar" };

const WEEKLY_OFF = { sun: "Sundays", sun_2_4_sat: "Sundays, 2nd & 4th Saturdays", sun_sat: "Saturdays & Sundays" } as const;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; view?: string; types?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("calendar")) return <ModuleOff name="The academic calendar" />;
  if (!ctx.perms.hasAny("calendar.manage", "calendar.view")) return <NoAccess what="the academic calendar" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={CalendarDays} title="No session yet" description="Create an academic session first; the calendar belongs to it." />;
  const canManage = ctx.perms.has("calendar.manage") && !ctx.readOnly;
  const today = todayISO(ctx.school.timeZone);
  const first = session.startDate.slice(0, 7);
  const last = session.endDate.slice(0, 7);
  const want = isMonth(sp.month) ? sp.month : today.slice(0, 7);
  const month = want < first ? first : want > last ? last : want;
  const view = sp.view === "list" ? "list" : "month";
  const types = (sp.types ?? "").split(",").filter((t): t is CalendarType => (CALENDAR_TYPES as readonly string[]).includes(t));
  const { start, end } = monthBounds(month);

  const data = await withAdmin(async (tx) => {
    const [items, kinds, counts, structure, settings] = await Promise.all([
      listEvents(tx, ctx.school.id, session.id, view === "list" ? { from: session.startDate, to: session.endDate, sections: "all", types } : { from: start, to: end, sections: "all", types }),
      dayKinds(tx, ctx.school.id, start, end, { session }),
      sessionDayCounts(tx, ctx.school.id, session, today),
      structureOverview(tx, ctx.school.id, session.id),
      getSettings(tx, ctx.school.id),
    ]);
    return { items, kinds, counts, structure, weeklyOff: settings["calendar.weeklyOff"] };
  });
  const classes = data.structure
    .filter((c) => c.sections.length)
    .map((c) => ({ id: c.id, name: c.name, sections: c.sections.map((s) => ({ id: s.id, label: `${c.shortName}-${s.name}` })) }));
  const kinds = Object.fromEntries([...data.kinds].map(([d, k]) => [d, k.kind]));
  const link = (o: { view?: string; types?: string[] }) => {
    const p = new URLSearchParams();
    p.set("month", month);
    if ((o.view ?? view) === "list") p.set("view", "list");
    const t = o.types ?? types;
    if (t.length) p.set("types", t.join(","));
    return `/admin/calendar?${p}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Academic calendar"
        description="Holidays, events and PTMs for the whole year. Parents and teachers see the parts meant for them; holidays decide which days attendance is taken."
        actions={
          <>
            <ExportButton href={`/admin/calendar/export${types.length ? `?types=${types.join(",")}` : ""}`} label="Export year" />
            <div className="flex rounded-lg border bg-card p-0.5 shadow-soft">
            {[
              ["month", "Month", LayoutGrid],
              ["list", "Year list", List],
            ].map(([key, label, Icon]) => {
              const I = Icon as typeof List;
              return (
                <Link
                  key={key as string}
                  href={link({ view: key as string })}
                  className={cn("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition", view === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
                >
                  <I className="size-4" /> {label as string}
                </Link>
              );
            })}
            </div>
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="School days this year" value={data.counts.working} icon={CalendarRange} hint={`${data.counts.workingLeft} still to come`} />
        <StatCard label="Holidays" value={data.counts.holidayDays} icon={CalendarX2} tone="danger" hint="Days the school is closed, besides the weekly off" />
        <StatCard label="Events, PTMs & exams" value={data.counts.otherItems} icon={PartyPopper} tone="info" hint="Across the session" />
        <StatCard
          label="Weekly off"
          value={<span className="text-lg">{WEEKLY_OFF[data.weeklyOff]}</span>}
          icon={Settings2}
          tone="warning"
          hint={
            ctx.perms.has("settings.manage") ? (
              <Link href="/admin/settings" className="font-medium text-primary">
                Change in settings
              </Link>
            ) : (
              "Set by the school in settings"
            )
          }
        />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Show</span>
        <Link
          href={link({ types: [] })}
          className={cn("rounded-full border px-3 py-1 text-xs font-medium transition", !types.length ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
        >
          Everything
        </Link>
        {CALENDAR_TYPES.map((t) => {
          const on = types.includes(t);
          const st = TYPE_STYLE[t];
          return (
            <Link
              key={t}
              href={link({ types: on ? types.filter((x) => x !== t) : [...types, t] })}
              className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition", on ? st.chip : "hover:bg-muted")}
            >
              <span className={cn("size-2 rounded-full", st.dot)} />
              {st.plural}
            </Link>
          );
        })}
      </div>

      {view === "month" ? (
        <AdminCalendar month={month} items={data.items} kinds={kinds} today={today} canManage={canManage} classes={classes} basePath="/admin/calendar" typeFilter={types.join(",")} />
      ) : (
        <AdminCalendarList items={data.items} today={today} canManage={canManage} classes={classes} />
      )}
      {ctx.readOnly && <p className="mt-3 text-sm text-muted-foreground">This session is closed, so its calendar can&apos;t change.</p>}
    </div>
  );
}
