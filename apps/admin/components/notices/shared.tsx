import * as React from "react";
import { CalendarClock, CircleDashed, Send, Siren, XCircle } from "lucide-react";
import { NOTICE_STATUS_LABEL, NOTICE_TAGS, type NoticeStatus, type NoticeTag } from "@erp/contracts";
import { Badge, cn } from "@erp/ui";
import { formatDateTime } from "@/lib/format";

/** One colour per kind of notice, the same in the list, the detail and the preview. */
export const TAG_TONE: Record<NoticeTag, string> = {
  general: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300",
  event: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  holiday: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  exam: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  fees: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  meeting: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

export function TagBadge({ tag, className }: { tag: NoticeTag; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", TAG_TONE[tag], className)}>{NOTICE_TAGS[tag]}</span>;
}

export function UrgentBadge() {
  return (
    <Badge tone="danger">
      <Siren /> Urgent
    </Badge>
  );
}

const STATUS_BADGE: Record<NoticeStatus, { tone: "warning" | "info" | "success" | "neutral"; Icon: typeof Send }> = {
  draft: { tone: "neutral", Icon: CircleDashed },
  scheduled: { tone: "info", Icon: CalendarClock },
  sent: { tone: "success", Icon: Send },
  cancelled: { tone: "warning", Icon: XCircle },
};

export function StatusBadge({ status }: { status: NoticeStatus }) {
  const { tone, Icon } = STATUS_BADGE[status];
  return (
    <Badge tone={tone}>
      <Icon /> {NOTICE_STATUS_LABEL[status]}
    </Badge>
  );
}

/** "Sent 12 Dec, 9:30 am", "Goes out 14 Dec, 7:00 am", "Draft, last changed …". */
export function whenLine(n: { status: NoticeStatus; sentAt: string | null; sendAt: string | null; updatedAt: string }) {
  if (n.status === "sent" && n.sentAt) return `Sent ${formatDateTime(n.sentAt)}`;
  if (n.status === "scheduled" && n.sendAt) return `Goes out ${formatDateTime(n.sendAt)}`;
  if (n.status === "cancelled") return `Cancelled · last changed ${formatDateTime(n.updatedAt)}`;
  return `Draft · last changed ${formatDateTime(n.updatedAt)}`;
}

export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** A thin two-part bar: read, and of those acknowledged. */
export function ReadBar({
  total,
  read,
  acknowledged,
  needsAck,
  className,
}: {
  total: number;
  read: number;
  acknowledged: number;
  needsAck: boolean;
  className?: string;
}) {
  return (
    <div className={cn("relative h-1.5 w-full overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <div className="absolute inset-y-0 left-0 rounded-full bg-primary/35 transition-all duration-500" style={{ width: `${pct(read, total)}%` }} />
      {needsAck && (
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary transition-all duration-500" style={{ width: `${pct(acknowledged, total)}%` }} />
      )}
      {!needsAck && <div className="absolute inset-y-0 left-0 rounded-full bg-primary transition-all duration-500" style={{ width: `${pct(read, total)}%` }} />}
    </div>
  );
}

/** "Today" style local value for <input type="datetime-local"> in India time. */
export function toLocalInput(d: Date) {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}

/** And back: the picked wall-clock time in India, as an ISO instant. */
export function fromLocalInput(v: string) {
  return new Date(`${v}:00+05:30`).toISOString();
}
