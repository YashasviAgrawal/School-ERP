"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Eye, FileText, Inbox } from "lucide-react";
import { DATA_REQUEST_KINDS, DATA_REQUEST_STATUS, type DataRequestKind, type DataRequestStatus } from "@erp/contracts";
import { Badge, cn } from "@erp/ui";

const TABS = [
  { href: "/privacy", label: "Requests", icon: Inbox, exact: true },
  { href: "/privacy/access-log", label: "Who opened records", icon: Eye },
  { href: "/privacy/notice", label: "Privacy notice", icon: FileText },
];

/** The privacy views, one link each, so a view can be bookmarked. */
export function PrivacyTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Privacy" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition",
              active ? "border-primary-ink text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

const KIND_TONE: Record<DataRequestKind, "info" | "warning" | "danger"> = { copy: "info", correct: "warning", erase: "danger" };

export function KindBadge({ kind }: { kind: DataRequestKind }) {
  return <Badge tone={KIND_TONE[kind]}>{DATA_REQUEST_KINDS[kind].short}</Badge>;
}

const STATUS_TONE: Record<DataRequestStatus, "warning" | "info" | "success" | "neutral"> = {
  open: "warning",
  working: "info",
  done: "success",
  declined: "neutral",
};
const STATUS_LABEL: Record<DataRequestStatus, string> = { ...DATA_REQUEST_STATUS, open: "Waiting" };

export function RequestStatusBadge({ status }: { status: DataRequestStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  );
}
