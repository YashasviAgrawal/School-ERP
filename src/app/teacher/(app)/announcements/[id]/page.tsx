import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, CircleCheck, Eye, ListChecks } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { announcementDetail, inbox } from "@/server/modules/announcements/service";
import { AppError } from "@/server/core/http/errors";
import { Badge } from "@/components/ui/badge";
import { NoticeBody } from "@/components/announcements/notice-card";
import { ReadMeter } from "@/components/announcements/sent-list";
import { MarkRead, SenderActions } from "@/components/announcements/notice-actions";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Notice" };

export default async function TeacherNotice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("announcements")) notFound();
  const tz = ctx.school.timeZone;
  const t = ctx.t;
  const N = t.teacher.nt;
  const data = await withTeacher(async (tx) => {
    const [received] = await inbox(tx, ctx.school.id, { userId: ctx.user.id, role: "staff" }, { id, limit: 1 });
    if (received) return { received, sent: null };
    const sent = await announcementDetail(tx, ctx.school.id, id, { userId: ctx.user.id, perms: ctx.perms }).catch((e) => {
      if (e instanceof AppError && (e.code === "NOT_FOUND" || e.code === "FORBIDDEN")) return null;
      throw e;
    });
    return { received: null, sent };
  });

  if (data.received) {
    const n = data.received;
    return (
      <div className="space-y-4">
        <Link href="/teacher/announcements" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowLeft className="size-4" /> {t.notices.title}
        </Link>
        {!n.read && <MarkRead id={n.id} staff />}
        <NoticeBody n={n} timeZone={tz} t={t} />
      </div>
    );
  }
  const a = data.sent;
  if (!a) notFound();
  const c = a.counts.family.total ? a.counts.family : a.counts.staff;
  const who = a.counts.family.total ? "parents" : "staff";

  return (
    <div className="space-y-4">
      <Link href="/teacher/announcements?tab=sent" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {N.sentNotices}
      </Link>
      <div>
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {a.status === "sent" && <Badge tone="success" dot>{N.sentAt(a.publishedAt ? t.dateTime(a.publishedAt, tz) : "")}</Badge>}
          {a.status === "scheduled" && <Badge tone="info" dot>{N.goesOutAt(a.scheduledFor ? t.dateTime(a.scheduledFor, tz) : "")}</Badge>}
          {a.status === "withdrawn" && <Badge dot>{N.withdrawn}</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          {N.to} <b className="font-medium text-foreground">{a.audience.label}</b>
        </p>
      </div>

      {a.status === "sent" && (
        <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-soft">
          <ReadMeter label={<span className="flex items-center gap-1"><Eye className="size-3" /> {N.openedBy(N.who[who])}</span>} part={c.read} total={c.total} />
          {a.needsAck && <ReadMeter label={<span className="flex items-center gap-1"><ListChecks className="size-3" /> {N.acknowledged}</span>} part={c.acked} total={c.total} tone="success" />}
          {a.counts.family.total > 0 &&
            (a.pending.length ? (
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">
                  {a.needsAck ? N.notAcked : N.notOpened} · {N.children(a.pending.length)}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {a.pending.slice(0, 60).map((p) => (
                    <span key={p.studentId} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs">
                      {p.name}
                      {p.label && <span className="text-muted-foreground"> · {p.label}</span>}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="flex items-center gap-2 border-t pt-3 text-sm font-medium text-success">
                <CircleCheck className="size-4" /> {a.needsAck ? N.everyAcked : N.everyOpened}
              </p>
            ))}
        </section>
      )}
      {a.status === "scheduled" && (
        <p className="flex items-start gap-2.5 rounded-2xl border border-info/30 bg-info-soft/50 p-3.5 text-sm">
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-info" /> {N.scheduledNote(a.scheduledFor ? t.dateTime(a.scheduledFor, tz) : "")}
        </p>
      )}

      <NoticeBody n={{ ...a, edited: !!a.editedAt }} timeZone={tz} when={a.status === "scheduled" ? N.scheduled : undefined} t={t} />

      {a.status !== "withdrawn" && a.mine && (
        <div className="grid grid-cols-2 gap-2">
          <SenderActions surface="teacher" id={a.id} status={a.status} editHref={`/teacher/announcements/${a.id}/edit`} afterHref="/teacher/announcements?tab=sent" />
        </div>
      )}
    </div>
  );
}
