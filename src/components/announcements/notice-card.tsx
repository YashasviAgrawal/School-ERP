import Link from "next/link";
import { CircleCheck, FileText, Megaphone, Paperclip, Siren } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { todayISO } from "@/lib/dates";
import { EN, type T } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type NoticeView = {
  id: string;
  title: string;
  body: string;
  urgent: boolean;
  needsAck: boolean;
  publishedAt: string | null;
  edited?: boolean;
  senderName: string;
  senderLabel: string;
  read?: boolean;
  acknowledgedAt?: string | null;
  file?: { name: string; type: string; url: string } | null;
};

/** "Today, 4:10 pm" / "Yesterday" / "12 Dec" — when a notice went out. */
export function noticeWhen(at: string | null, timeZone?: string, t: T = EN) {
  if (!at) return t.notices.notSentYet;
  const today = todayISO(timeZone);
  const day = todayISO(timeZone, new Date(at));
  if (day === today) return t.notices.todayAt(t.time(at, timeZone));
  const y = new Date(`${today}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  if (day === y.toISOString().slice(0, 10)) return t.notices.yesterdayAt(t.time(at, timeZone));
  return t.date(day, day.slice(0, 4) === today.slice(0, 4) ? "dayMonth" : "medium");
}

/** A notice in a list: who it's from, the title and the first lines. */
export function NoticeRow({ n, href, timeZone, t = EN }: { n: NoticeView; href: string; timeZone?: string; t?: T }) {
  const unread = n.read === false;
  const waitingAck = n.needsAck && !n.acknowledgedAt;
  return (
    <Link
      href={href}
      className={cn(
        "relative block rounded-2xl border bg-card p-4 shadow-soft transition active:scale-[0.99]",
        n.urgent && "border-danger/30 bg-danger-soft/30",
        unread && !n.urgent && "border-primary/25",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", n.urgent ? "bg-danger text-white" : "bg-warning-soft text-warning")}>
          {n.urgent ? <Siren className="size-[18px]" /> : <Megaphone className="size-[18px]" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className={cn("min-w-0 flex-1 truncate text-[15px]", unread ? "font-semibold" : "font-medium")}>{n.title}</p>
            <span className="shrink-0 text-[11px] text-muted-foreground">{noticeWhen(n.publishedAt, timeZone, t)}</span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{n.body}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-muted-foreground">
              {n.senderName} · {n.senderLabel}
            </span>
            {n.file && <Paperclip className="size-3 text-muted-foreground" aria-label={t.common.hasAttachment} />}
            {waitingAck && <span className="rounded-full bg-warning-soft px-2 py-0.5 font-semibold text-warning">{t.notices.pleaseAck}</span>}
            {n.needsAck && n.acknowledgedAt && (
              <span className="flex items-center gap-1 font-medium text-success">
                <CircleCheck className="size-3" /> {t.notices.thanks}
              </span>
            )}
          </div>
        </div>
        {unread && <span className="absolute right-3 top-3 size-2 rounded-full bg-primary" aria-label={t.common.unread} />}
      </div>
    </Link>
  );
}

/** A notice in full, as the people it went to see it. */
export function NoticeBody({ n, timeZone, footer, className, when, t = EN }: { n: NoticeView; timeZone?: string; footer?: React.ReactNode; className?: string; when?: string; t?: T }) {
  const isImage = n.file?.type.startsWith("image/");
  return (
    <article className={cn("overflow-hidden rounded-3xl border bg-card shadow-soft", n.urgent && "border-danger/40", className)}>
      {n.urgent && (
        <div className="flex items-center gap-2 bg-danger px-4 py-2 text-sm font-semibold text-white">
          <Siren className="size-4" /> {t.notices.urgent}
        </div>
      )}
      <div className="p-5">
        <div className="flex items-center gap-3">
          <Avatar name={n.senderName} size={40} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-semibold">{n.senderName}</p>
            <p className="truncate text-xs text-muted-foreground">{n.senderLabel}</p>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">{when ?? noticeWhen(n.publishedAt, timeZone, t)}</span>
        </div>
        <h2 className="mt-4 text-xl font-semibold leading-snug tracking-tight text-balance">{n.title || t.notices.yourTitle}</h2>
        <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/90">{n.body || t.notices.yourMessage}</p>
        {n.file &&
          (isImage && n.file.url ? (
            <a href={n.file.url} target="_blank" rel="noreferrer" className="mt-4 block overflow-hidden rounded-2xl border bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
              <img src={n.file.url} alt={n.file.name} className="max-h-96 w-full object-contain" />
            </a>
          ) : (
            <a
              href={n.file.url || undefined}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-sm transition hover:bg-muted"
            >
              <span className="flex size-9 items-center justify-center rounded-lg bg-danger-soft text-danger">
                <FileText className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{n.file.name}</span>
              <span className="text-xs font-medium text-primary">{t.common.open}</span>
            </a>
          ))}
        {n.edited && <p className="mt-3 text-xs text-muted-foreground">{t.notices.edited}</p>}
      </div>
      {footer}
    </article>
  );
}
