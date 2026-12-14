import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, CircleCheck, Eye, GraduationCap, ListChecks, Undo2, UsersRound } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { announcementDetail, canAnnounce } from "@/server/modules/announcements/service";
import { AppError } from "@/server/core/http/errors";
import { Badge } from "@/components/ui/badge";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NoticeBody } from "@/components/announcements/notice-card";
import { ReadMeter } from "@/components/announcements/sent-list";
import { SenderActions } from "@/components/announcements/notice-actions";
import { fmtDateTime } from "@/lib/dates";
import { isUuid, percent, pluralize } from "@/lib/utils";

export const metadata = { title: "Notice" };

export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("announcements")) return <ModuleOff name="Announcements" />;
  if (!canAnnounce(ctx.perms)) return <NoAccess what="announcements" />;
  const tz = ctx.school.timeZone;
  const a = await withAdmin((tx) => announcementDetail(tx, ctx.school.id, id, { userId: ctx.user.id, perms: ctx.perms })).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const fam = a.counts.family;
  const staff = a.counts.staff;
  // group the families still to read by class
  const pendingBy = new Map<string, typeof a.pending>();
  for (const p of a.pending) pendingBy.set(p.label ?? "No class", [...(pendingBy.get(p.label ?? "No class") ?? []), p]);

  return (
    <div>
      <Link href="/admin/announcements" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Announcements
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            {a.status === "sent" && <Badge tone="success" dot>Sent {a.publishedAt && fmtDateTime(a.publishedAt, tz)}</Badge>}
            {a.status === "scheduled" && <Badge tone="info" dot>Goes out {a.scheduledFor && fmtDateTime(a.scheduledFor, tz)}</Badge>}
            {a.status === "withdrawn" && <Badge dot>Withdrawn</Badge>}
            {a.urgent && <Badge tone="danger">Urgent</Badge>}
            {a.needsAck && <Badge tone="primary">Asks for acknowledgement</Badge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{a.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            To <b className="font-medium text-foreground">{a.audience.label}</b> · from {a.senderName}, {a.senderLabel}
          </p>
        </div>
        {a.status !== "withdrawn" && (a.mine || ctx.perms.schoolWide("announcements.send_school")) && (
          <div className="flex shrink-0 gap-2">
            <SenderActions surface="admin" id={a.id} status={a.status} editHref={`/admin/announcements/${a.id}/edit`} afterHref="/admin/announcements" />
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {a.status === "sent" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {fam.total > 0 && (
                <section className="rounded-2xl border bg-card p-4 shadow-soft">
                  <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <UsersRound className="size-4" />
                    </span>
                    Parents
                    <span className="ml-auto text-2xl font-semibold tabular-nums">{percent(fam.read, fam.total)}%</span>
                  </p>
                  <ReadMeter label={<span className="flex items-center gap-1"><Eye className="size-3" /> Opened it</span>} part={fam.read} total={fam.total} />
                  {a.needsAck && <ReadMeter className="mt-3" label={<span className="flex items-center gap-1"><ListChecks className="size-3" /> Acknowledged</span>} part={fam.acked} total={fam.total} tone="success" />}
                </section>
              )}
              {staff.total > 0 && (
                <section className="rounded-2xl border bg-card p-4 shadow-soft">
                  <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <span className="flex size-7 items-center justify-center rounded-lg bg-info-soft text-info">
                      <GraduationCap className="size-4" />
                    </span>
                    Staff
                    <span className="ml-auto text-2xl font-semibold tabular-nums">{percent(staff.read, staff.total)}%</span>
                  </p>
                  <ReadMeter label={<span className="flex items-center gap-1"><Eye className="size-3" /> Opened it</span>} part={staff.read} total={staff.total} />
                </section>
              )}
            </div>
          )}

          {a.status === "sent" && fam.total > 0 && (
            <section className="rounded-2xl border bg-card shadow-soft">
              <header className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
                <div>
                  <h2 className="font-semibold">{a.needsAck ? "Not acknowledged yet" : "Not opened yet"}</h2>
                  <p className="text-xs text-muted-foreground">
                    {a.pending.length ? `${pluralize(a.pending.length, "child", "children")} whose parents haven't ${a.needsAck ? "acknowledged" : "opened it"}` : "Every family has seen it."}
                  </p>
                </div>
                {!a.pending.length && <CircleCheck className="size-6 text-success" />}
              </header>
              {a.pending.length > 0 && (
                <div className="max-h-[28rem] space-y-4 overflow-y-auto p-5">
                  {[...pendingBy].map(([label, list]) => (
                    <div key={label}>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {label === "No class" ? label : `Class ${label}`} <span className="font-normal">· {list.length}</span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {list.map((p) => (
                          <span key={p.studentId} className="rounded-full border bg-muted/40 px-3 py-1 text-sm">
                            {p.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                  {a.pending.length >= 200 && <p className="text-xs text-muted-foreground">Showing the first 200.</p>}
                </div>
              )}
            </section>
          )}

          {a.status === "scheduled" && (
            <div className="flex items-start gap-3 rounded-2xl border border-info/30 bg-info-soft/50 p-4">
              <CalendarClock className="mt-0.5 size-5 text-info" />
              <div className="text-sm">
                <p className="font-semibold">Scheduled for {a.scheduledFor && fmtDateTime(a.scheduledFor, tz)}</p>
                <p className="text-muted-foreground">It goes to {a.audience.label.toLowerCase()} at that time, to whoever is in those classes then. Edit it to change anything, or to send it now.</p>
              </div>
            </div>
          )}
          {a.status === "withdrawn" && (
            <div className="flex items-start gap-3 rounded-2xl border bg-muted/50 p-4">
              <Undo2 className="mt-0.5 size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">This notice was withdrawn. Parents and staff no longer see it.</p>
            </div>
          )}
        </div>

        <aside className="self-start lg:sticky lg:top-20">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">As people see it</p>
          <NoticeBody
            n={{ ...a, edited: !!a.editedAt }}
            timeZone={tz}
            when={a.status === "scheduled" ? "Scheduled" : undefined}
          />
        </aside>
      </div>
    </div>
  );
}
