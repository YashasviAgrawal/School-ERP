"use client";
import { CalendarOff, FileBadge, HelpCircle, Handshake, UserPen, type LucideIcon } from "lucide-react";
import {
  CERTIFICATE_LABEL,
  CORRECTION_FIELD_LABEL,
  GENDER_LABEL,
  REQUEST_KIND_INFO,
  REQUEST_STATUS_LABEL,
  leaveDaysLabel,
  type CorrectionField,
  type Gender,
  type RequestKind,
  type RequestStatus,
  type RequestView,
} from "@erp/contracts";
import { Badge, cn } from "@erp/ui";
import { formatDateTime } from "@/lib/format";
import { shortDay } from "../attendance/shared";

export const KIND_LOOK: Record<RequestKind, { icon: LucideIcon; short: string; chip: string }> = {
  leave: { icon: CalendarOff, short: "Leave", chip: "bg-info-soft text-info" },
  meeting: { icon: Handshake, short: "Meeting", chip: "bg-primary/10 text-primary-ink" },
  query: { icon: HelpCircle, short: "Question", chip: "bg-muted text-foreground/80" },
  certificate: { icon: FileBadge, short: "Certificate", chip: "bg-success-soft text-success" },
  profile: { icon: UserPen, short: "Correction", chip: "bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,black)] dark:text-warning" },
};

export function KindIcon({ kind, className }: { kind: RequestKind; className?: string }) {
  const k = KIND_LOOK[kind];
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", k.chip, className)} title={REQUEST_KIND_INFO[kind].label}>
      <k.icon className="size-[18px]" />
    </span>
  );
}

const STATUS_TONE: Record<RequestStatus, "warning" | "info" | "success" | "danger" | "neutral"> = {
  submitted: "warning",
  in_review: "info",
  approved: "success",
  resolved: "success",
  rejected: "danger",
  withdrawn: "neutral",
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {status === "submitted" ? "Waiting" : REQUEST_STATUS_LABEL[status]}
    </Badge>
  );
}

/** "Mon, 22 Dec to Tue, 23 Dec" or one day. */
export function leaveRange(from: string, to: string) {
  return from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`;
}

/** "13 Mar 2014" */
export const fullDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** A corrected value as people read it: a date in words, a gender as the school says it. */
export function correctionValue(field: CorrectionField | null, value: string | null) {
  if (!value) return "";
  if (field === "dateOfBirth" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return fullDate(value);
  if (field === "gender" && value in GENDER_LABEL) return GENDER_LABEL[value as Gender];
  return value;
}

/** The one line a list shows about a request, under the child's name. */
export function requestLine(r: RequestView) {
  if (r.kind === "leave" && r.from && r.to) return `${leaveRange(r.from, r.to)}${r.days !== null ? ` · ${leaveDaysLabel(r.days)}` : ""}`;
  if (r.kind === "certificate" && r.certificate) return CERTIFICATE_LABEL[r.certificate];
  if (r.kind === "profile" && r.field)
    return `${CORRECTION_FIELD_LABEL[r.field]}${r.field === "other" ? "" : ` should be ${correctionValue(r.field, r.value)}`}`;
  if (r.kind === "meeting" && r.meetingAt) return `Meeting on ${formatDateTime(r.meetingAt)}`;
  return REQUEST_KIND_INFO[r.kind].label;
}

/** "3 days", "5 hours": how long a request has been open. */
export function waited(iso: string, now = Date.now()) {
  const hours = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 3_600_000));
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 1) return hours === 1 ? "1 hour" : `${hours} hours`;
  return "less than an hour";
}
