import { firstName } from "@/lib/utils";
import Link from "next/link";
import { count, eq, and, isNull } from "drizzle-orm";
import { ArrowRight, CalendarCheck, CalendarDays, GraduationCap, Inbox, Layers, Megaphone, Plus, UserCog, Users } from "lucide-react";
import { dayOverview } from "@/server/modules/attendance/service";
import { upcoming } from "@/server/core/calendar";
import { UpcomingList } from "@/components/calendar/agenda";
import { Progress } from "@/components/ui/misc";
import { PageHeader, StatCard } from "@/components/ui/display";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { withAdmin } from "@/server/context/admin";
import { students, staff } from "@/server/core/people/schema";
import { sections } from "@/server/core/academics/schema";
import { greeting, fmtDate, todayISO } from "@/lib/dates";
import { getSetupChecklist } from "@/server/core/platform/setup";
import { SetupChecklist } from "@/components/admin/setup-checklist";
import { openCount, schoolList } from "@/server/modules/requests/service";
import { canAnnounce, sentList } from "@/server/modules/announcements/service";
import { KIND_STYLE, StatusBadge } from "@/components/requests/styles";
import { ReadMeter, mainCounts } from "@/components/announcements/sent-list";
import { fmtRelative } from "@/lib/dates";

export default async function AdminDashboard() {
  const data = await withAdmin(async (tx, ctx) => {
    const sid = ctx.school.id;
    const [[st], [sf], [sec]] = await Promise.all([
      tx.select({ n: count() }).from(students).where(and(eq(students.schoolId, sid), eq(students.status, "active"), isNull(students.deletedAt))),
      tx.select({ n: count() }).from(staff).where(and(eq(staff.schoolId, sid), eq(staff.status, "active"), isNull(staff.deletedAt))),
      ctx.session ? tx.select({ n: count() }).from(sections).where(and(eq(sections.schoolId, sid), eq(sections.sessionId, ctx.session.id))) : Promise.resolve([{ n: 0 }]),
    ]);
    const checklist = ctx.school.status === "onboarding" ? await getSetupChecklist(tx, sid, ctx.perms.enabledModules) : null;
    const today = todayISO(ctx.school.timeZone);
    const live = ctx.session && ctx.session.id === ctx.currentSession?.id ? ctx.session : null;
    const attendance = live && ctx.perms.has("attendance.view") && ctx.perms.schoolWide("attendance.view") ? (await dayOverview(tx, sid, live, today)).summary : null;
    const next = live && ctx.perms.moduleEnabled("calendar") ? await upcoming(tx, sid, live.id, today, "all", 30, 5) : [];
    const handlesRequests = ctx.perms.moduleEnabled("requests") && ctx.perms.has("requests.act");
    const [waiting, oldest, notices] = await Promise.all([
      handlesRequests ? openCount(tx, sid, ctx.perms) : 0,
      handlesRequests ? schoolList(tx, sid, ctx.perms, { view: "open" }, 4) : [],
      canAnnounce(ctx.perms) ? sentList(tx, sid, { userId: ctx.user.id, perms: ctx.perms }, { status: "sent" }, 1) : null,
    ]);
    return { ctx, students: st.n, staff: sf.n, sections: sec.n, checklist, attendance, next, today, requests: handlesRequests ? { waiting, oldest } : null, notice: notices?.[0] ?? null, canNotice: !!notices };
  });
  const { ctx } = data;
  return (
    <>
      <PageHeader
        eyebrow={fmtDate(todayISO(ctx.school.timeZone), "long")}
        title={`${greeting(ctx.school.timeZone)}, ${firstName(ctx.user.name)}`}
        description={`Here's what's happening at ${ctx.school.name} today.`}
      />
      {data.checklist && (
        <SetupChecklist
          schoolName={ctx.school.shortName || ctx.school.name}
          steps={data.checklist.steps}
          requiredDone={data.checklist.requiredDone}
          requiredTotal={data.checklist.requiredTotal}
          canGoLive={data.checklist.canGoLive}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active students" value={data.students.toLocaleString("en-IN")} icon={Users} tone="primary" hint={ctx.session ? `Session ${ctx.session.name}` : "No session yet"} />
        <StatCard label="Staff" value={data.staff} icon={UserCog} tone="info" />
        <StatCard label="Sections" value={data.sections} icon={Layers} tone="success" />
        <StatCard label="Your roles" value={ctx.roles.length} icon={GraduationCap} tone="warning" hint={ctx.roles.map((r) => r.name).join(", ")} />
      </div>
      {(data.attendance || data.next.length > 0) && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {data.attendance && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <CalendarCheck className="size-4 text-success" /> Attendance today
                  </CardTitle>
                  <CardDescription>{data.attendance.schoolDay ? `${data.attendance.marked} of ${data.attendance.sections} registers taken` : `No school today${data.attendance.dayTitle ? ` — ${data.attendance.dayTitle}` : ""}`}</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/admin/attendance">
                    Open <ArrowRight />
                  </Link>
                </Button>
              </CardHeader>
              {data.attendance.schoolDay && (
                <CardContent>
                  <div className="flex items-end gap-6">
                    <div>
                      <p className="text-4xl font-semibold tracking-tight tabular-nums">{data.attendance.percent === null ? "–" : `${data.attendance.percent}%`}</p>
                      <p className="text-xs text-muted-foreground">in school</p>
                    </div>
                    <div className="flex gap-4 pb-1 text-sm">
                      <span>
                        <b className="tabular-nums text-danger">{data.attendance.counts.absent}</b> absent
                      </span>
                      <span>
                        <b className="tabular-nums text-warning">{data.attendance.counts.late}</b> late
                      </span>
                      <span>
                        <b className="tabular-nums text-info">{data.attendance.counts.leave}</b> on leave
                      </span>
                    </div>
                  </div>
                  <Progress value={data.attendance.sections ? (data.attendance.marked / data.attendance.sections) * 100 : 0} className="mt-4" />
                  {data.attendance.marked < data.attendance.sections && (
                    <Link href="/admin/attendance?show=pending" className="mt-2 inline-block text-xs font-medium text-warning hover:underline">
                      {data.attendance.sections - data.attendance.marked} class{data.attendance.sections - data.attendance.marked > 1 ? "es" : ""} not taken yet
                    </Link>
                  )}
                </CardContent>
              )}
            </Card>
          )}
          {data.next.length > 0 && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <CalendarDays className="size-4 text-rose-500" /> Coming up
                  </CardTitle>
                  <CardDescription>The next 30 days on the school calendar</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/admin/calendar">
                    Calendar <ArrowRight />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                <UpcomingList items={data.next} today={data.today} showAudience />
              </CardContent>
            </Card>
          )}
        </div>
      )}
      {(data.requests || data.canNotice) && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {data.requests && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Inbox className="size-4 text-primary" /> Parent requests
                  </CardTitle>
                  <CardDescription>{data.requests.waiting ? `${data.requests.waiting} waiting for an answer, oldest first` : "Nothing waiting. All caught up."}</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/admin/requests">
                    Open <ArrowRight />
                  </Link>
                </Button>
              </CardHeader>
              {data.requests.oldest.length > 0 && (
                <CardContent className="space-y-1">
                  {data.requests.oldest.map((r) => {
                    const K = KIND_STYLE[r.kind];
                    return (
                      <Link key={r.id} href={`/admin/requests/${r.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-muted">
                        <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${K.tone}`}>
                          <K.icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {r.student.name} <span className="font-normal text-muted-foreground">· {r.type}</span>
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {fmtRelative(r.createdAt)} · {r.summary}
                          </span>
                        </span>
                        <StatusBadge status={r.status} />
                      </Link>
                    );
                  })}
                </CardContent>
              )}
            </Card>
          )}
          {data.canNotice && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Megaphone className="size-4 text-warning" /> Announcements
                  </CardTitle>
                  <CardDescription>{data.notice ? "How the latest notice is landing" : "Nothing sent yet"}</CardDescription>
                </div>
                <Button asChild size="sm">
                  <Link href="/admin/announcements/new">
                    <Plus /> New notice
                  </Link>
                </Button>
              </CardHeader>
              {data.notice && (
                <CardContent>
                  <Link href={`/admin/announcements/${data.notice.id}`} className="-mx-2 block rounded-xl px-2 py-2 transition hover:bg-muted">
                    <p className="truncate font-medium">{data.notice.title}</p>
                    <p className="mb-3 truncate text-xs text-muted-foreground">
                      {data.notice.audience} · {fmtRelative(data.notice.at)}
                    </p>
                    {(() => {
                      const c = mainCounts(data.notice.counts);
                      return (
                        <div className={data.notice.needsAck ? "grid grid-cols-2 gap-3" : ""}>
                          <ReadMeter label={`Read by ${c.who}`} part={c.read} total={c.total} />
                          {data.notice.needsAck && <ReadMeter label="Acknowledged" part={c.acked} total={c.total} tone="success" />}
                        </div>
                      );
                    })()}
                  </Link>
                </CardContent>
              )}
            </Card>
          )}
        </div>
      )}
      <Card className="mt-6">
        <CardHeader>
          <div>
            <CardTitle>Quick links</CardTitle>
            <CardDescription>Jump straight to what you do most.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href="/admin/students">Students <ArrowRight /></Link></Button>
          <Button asChild variant="outline"><Link href="/admin/staff">Staff <ArrowRight /></Link></Button>
          <Button asChild variant="outline"><Link href="/admin/roles">Roles & permissions <ArrowRight /></Link></Button>
        </CardContent>
      </Card>
    </>
  );
}
