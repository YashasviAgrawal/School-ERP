import { CalendarOff, FileBadge, Handshake, MessageCircleQuestion, UserPen, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { RequestKind, RequestStatus } from "@/server/modules/requests/schema";
import { EN, type T } from "@/lib/i18n";

export const KIND_STYLE: Record<RequestKind, { icon: LucideIcon; tone: string; label: string }> = {
  leave: { icon: CalendarOff, tone: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300", label: "Leave" },
  profile_correction: { icon: UserPen, tone: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300", label: "Profile correction" },
  certificate: { icon: FileBadge, tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", label: "Certificate" },
  meeting: { icon: Handshake, tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", label: "Meeting" },
  query: { icon: MessageCircleQuestion, tone: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300", label: "Query" },
};

const STATUS: Record<RequestStatus, { label: string; tone: "info" | "warning" | "success" | "danger" | "neutral" }> = {
  submitted: { label: "Submitted", tone: "info" },
  in_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  resolved: { label: "Resolved", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export function StatusBadge({ status, className, t = EN }: { status: RequestStatus; className?: string; t?: T }) {
  const s = STATUS[status];
  return (
    <Badge tone={s.tone} dot className={className}>
      {t.requestStatus[status]}
    </Badge>
  );
}

export function statusText(status: RequestStatus, t: T = EN) {
  return t.requestStatus[status];
}

export function KindIcon({ kind, className }: { kind: RequestKind; className?: string }) {
  const k = KIND_STYLE[kind];
  return (
    <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${k.tone} ${className ?? ""}`}>
      <k.icon className="size-5" />
    </span>
  );
}

const CORRECTABLE: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  dateOfBirth: "Date of birth",
  gender: "Gender",
  bloodGroup: "Blood group",
  addressLine: "Address",
  city: "City",
  state: "State",
  pincode: "PIN code",
};

export function fieldLabel(field: string, t: T = EN) {
  return t.requests.fields[field] ?? CORRECTABLE[field] ?? field;
}
