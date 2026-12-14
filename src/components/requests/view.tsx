import Link from "next/link";
import { ArrowRight, CalendarDays, Clock3, FileText, Paperclip } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { KIND_STYLE, KindIcon, StatusBadge, fieldLabel, statusText } from "@/components/requests/styles";
import { eachDay } from "@/lib/dates";
import { EN, typeText, type T } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { RequestDetail, RequestRow } from "@/server/modules/requests/service";

function correctionValue(field: string, v: string | null, t: T) {
  if (!v) return null;
  if (field === "dateOfBirth" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return t.date(v, "medium");
  if (field === "gender") {
    const g = v[0].toUpperCase() + v.slice(1);
    return t.requests.form.genders[g] ?? g;
  }
  return v;
}

/**
 * The one-line summary in the reader's language. The stored summary is English
 * (the admin panel and the API use it as is); the apps rebuild it from the details.
 */
export function summaryText(r: Pick<RequestRow, "kind" | "summary" | "fromDate" | "toDate" | "details">, t: T) {
  if (t.lang === "en") return r.summary;
  const d = r.details;
  const span = (from: string, to: string) =>
    from === to ? t.date(from, "short") : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${t.date(to, "short")}` : `${t.date(from, "short")} – ${t.date(to, "short")}`;
  switch (r.kind) {
    case "leave":
      return r.fromDate && d.reason ? `${span(r.fromDate, r.toDate ?? r.fromDate)} (${t.common.days(eachDay(r.fromDate, r.toDate ?? r.fromDate).length)}) · ${d.reason}` : r.summary;
    case "profile_correction":
      return d.changes?.length ? d.changes.map((c) => fieldLabel(c.field, t)).join(", ") : r.summary;
    case "certificate":
      return d.certificate ? `${t.requests.certificates[d.certificate as "tc"] ?? d.certificate} · ${d.purpose ?? ""}` : r.summary;
    case "meeting":
      return d.topic ? `${d.topic}${r.fromDate ? ` · ${t.date(r.fromDate, "short")}` : ""}${d.preferredTime ? `, ${d.preferredTime}` : ""}` : r.summary;
    default:
      return r.summary;
  }
}

/** How long it has been waiting, or when it was settled. */
function waitText(r: RequestRow, t: T) {
  const open = r.status === "submitted" || r.status === "in_review";
  return open ? t.requests.raised(t.relative(r.createdAt)) : t.requests.ago(statusText(r.status, t), t.relative(r.lastActivityAt));
}

/** Requests as tappable cards: the office and teachers see the child; parents see the type. */
export function RequestList({ rows, hrefFor, show = "student", t = EN }: { rows: RequestRow[]; hrefFor: (id: string) => string; show?: "student" | "type"; t?: T }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const old = (r.status === "submitted" || r.status === "in_review") && Date.parse(r.lastActivityAt) < Date.parse(new Date().toISOString()) - 48 * 3600_000;
        return (
          <li key={r.id}>
            <Link href={hrefFor(r.id)} className="flex items-start gap-3 rounded-2xl border bg-card p-3.5 shadow-soft transition hover:border-primary/30 active:scale-[0.99]">
              {show === "student" ? (
                <div className="relative">
                  <Avatar name={r.student.name} src={r.student.photo} size={42} />
                  <span className={cn("absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-md ring-2 ring-card", KIND_STYLE[r.kind].tone)}>
                    {(() => {
                      const Icon = KIND_STYLE[r.kind].icon;
                      return <Icon className="size-3" />;
                    })()}
                  </span>
                </div>
              ) : (
                <KindIcon kind={r.kind} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="min-w-0 flex-1 truncate font-semibold">
                    {show === "student" ? (
                      <>
                        {r.student.name}
                        {r.student.label && <span className="font-normal text-muted-foreground"> · {r.student.label}</span>}
                      </>
                    ) : (
                      typeText(t, r.type)
                    )}
                  </p>
                  <StatusBadge status={r.status} className="shrink-0" t={t} />
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm text-foreground/80">
                  {show === "student" && <span className="font-medium">{typeText(t, r.type)}: </span>}
                  {summaryText(r, t)}
                </p>
                <p className={cn("mt-1 flex items-center gap-1 text-xs", old ? "font-medium text-warning" : "text-muted-foreground")}>
                  <Clock3 className="size-3" /> {waitText(r, t)}
                  {show === "student" && <span className="text-muted-foreground">{t.teacher.rq.by(r.raisedBy)}</span>}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** What was asked, laid out by kind. */
export function RequestDetails({ r, t = EN }: { r: RequestDetail; t?: T }) {
  const L = t.requests.detail;
  const d = r.details;
  const rows: { label: string; value: React.ReactNode }[] = [];
  if (r.kind === "leave" && r.fromDate) {
    const days = eachDay(r.fromDate, r.toDate ?? r.fromDate).length;
    rows.push({
      label: L.days,
      value: (
        <span className="flex flex-wrap items-center gap-1.5">
          <CalendarDays className="size-4 text-sky-600" />
          {r.fromDate === r.toDate ? t.date(r.fromDate, "weekday") : L.to(t.date(r.fromDate, "short"), t.date(r.toDate!, "medium"))}
          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">{t.common.days(days)}</span>
        </span>
      ),
    });
    if (d.reason) rows.push({ label: L.reason, value: d.reason });
  }
  if (r.kind === "certificate") {
    rows.push({ label: L.certificate, value: t.requests.certificates[(d.certificate ?? "") as keyof T["requests"]["certificates"]] ?? d.certificate });
    if (d.purpose) rows.push({ label: L.neededFor, value: d.purpose });
  }
  if (r.kind === "meeting") {
    if (d.topic) rows.push({ label: L.about, value: d.topic });
    rows.push({ label: L.preferred, value: [r.fromDate ? t.date(r.fromDate, "weekday") : L.anyDay, d.preferredTime].filter(Boolean).join(", ") });
  }
  if (r.kind === "query" && d.message) rows.push({ label: L.question, value: <span className="whitespace-pre-wrap">{d.message}</span> });
  if (r.kind === "profile_correction" && d.reason) rows.push({ label: L.note, value: d.reason });

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <dl className="divide-y rounded-xl border">
          {rows.map((x) => (
            <div key={x.label} className="grid grid-cols-[110px_1fr] gap-3 px-3.5 py-2.5 text-sm">
              <dt className="text-muted-foreground">{x.label}</dt>
              <dd className="min-w-0 font-medium">{x.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {r.kind === "profile_correction" && d.changes && (
        <ul className="divide-y rounded-xl border">
          {d.changes.map((c) => (
            <li key={c.field} className="px-3.5 py-2.5 text-sm">
              <p className="text-xs font-medium text-muted-foreground">{fieldLabel(c.field, t)}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className={cn(c.from ? "text-muted-foreground line-through decoration-danger/50" : "italic text-muted-foreground")}>{correctionValue(c.field, c.from, t) ?? t.common.notSet}</span>
                <ArrowRight className="size-3.5 text-muted-foreground" />
                <span className="font-semibold text-success">{correctionValue(c.field, c.to, t)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {r.file && (
        <a href={r.file.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition hover:bg-muted">
          {r.file.type.startsWith("image/") ? <Paperclip className="size-4 text-primary" /> : <FileText className="size-4 text-danger" />}
          <span className="min-w-0 flex-1 truncate font-medium">{r.file.name}</span>
          <span className="text-xs font-medium text-primary">{t.common.open}</span>
        </a>
      )}
    </div>
  );
}

/** The conversation: replies as bubbles, status changes as quiet lines. "mine" sits on the right. */
export function RequestThread({ r, mine, timeZone, t = EN }: { r: RequestDetail; mine: "family" | "school"; timeZone: string; t?: T }) {
  return (
    <ol className="space-y-3">
      {r.thread.map((c) =>
        c.kind === "status" ? (
          <li key={c.id} className="flex flex-col items-center gap-1 py-1 text-center">
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="h-px w-8 bg-border" />
              {c.status && <StatusBadge status={c.status} t={t} />}
              <span>
                {c.author} · {t.dateTime(c.at, timeZone)}
              </span>
              <span className="h-px w-8 bg-border" />
            </span>
            {c.body && <p className="max-w-[85%] rounded-xl bg-muted px-3 py-2 text-sm">{c.body}</p>}
          </li>
        ) : (
          <li key={c.id} className={cn("flex flex-col", c.side === mine ? "items-end" : "items-start")}>
            <div className={cn("max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed", c.side === mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border bg-card")}>
              <p className="whitespace-pre-wrap">{c.body}</p>
            </div>
            <span className="mt-1 px-1 text-[11px] text-muted-foreground">
              {c.author} · {t.dateTime(c.at, timeZone)}
            </span>
          </li>
        ),
      )}
    </ol>
  );
}
