"use client";

import * as React from "react";
import {
  Award,
  Bell,
  CalendarCheck,
  CalendarDays,
  CheckCheck,
  Clock,
  Inbox,
  Megaphone,
  NotebookPen,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { markAllReadAction, openNotificationAction } from "@/server/core/notifications/actions";
import { useT } from "@/lib/i18n/client";
import type { T } from "@/lib/i18n";

export type FeedItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  tone: "info" | "success" | "warning" | "danger";
  createdAt: string;
  read: boolean;
  childName?: string | null;
};

const ICONS: [string, LucideIcon][] = [
  ["attendance", CalendarCheck],
  ["diary", NotebookPen],
  ["homework", NotebookPen],
  ["test", Award],
  ["exam", Award],
  ["marks", Award],
  ["result", Award],
  ["report", Award],
  ["announcement", Megaphone],
  ["notice", Megaphone],
  ["request", Inbox],
  ["leave", Inbox],
  ["calendar", CalendarDays],
  ["timetable", Clock],
  ["security", ShieldCheck],
];

const TONES = {
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

function iconFor(type: string) {
  return ICONS.find(([k]) => type.startsWith(k))?.[1] ?? Bell;
}

function groupOf(iso: string, t: T) {
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = (day(now) - day(d)) / 86400000;
  return diff <= 0 ? t.common.today : diff === 1 ? t.common.yesterday : diff < 7 ? t.common.thisWeek : t.common.earlier;
}

export function NotificationFeed({ surface, items, compact }: { surface: "admin" | "teacher" | "family"; items: FeedItem[]; compact?: boolean }) {
  const t = useT();
  const [pending, start] = React.useTransition();
  const [local, markLocal] = React.useOptimistic(items, (list: FeedItem[], id: string | "all") =>
    list.map((i) => (id === "all" || i.id === id ? { ...i, read: true } : i)),
  );
  const unread = local.filter((i) => !i.read).length;

  const groups = React.useMemo(() => {
    const map = new Map<string, FeedItem[]>();
    for (const i of local) {
      const g = groupOf(i.createdAt, t);
      map.set(g, [...(map.get(g) ?? []), i]);
    }
    return [...map.entries()];
  }, [local, t]);

  if (!local.length) {
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed bg-card/60 px-6 py-14 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Bell className="size-6" />
        </span>
        <p className="mt-4 font-semibold">{t.notifications.caughtUp}</p>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          {t.notifications.caughtUpHint}
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{unread ? t.notifications.unread(unread) : t.notifications.allRead}</p>
        {unread > 0 && (
          <Button
            variant="ghost"
            size="sm"
            loading={pending}
            onClick={() =>
              start(async () => {
                markLocal("all");
                await markAllReadAction(surface);
                toast.success(t.notifications.allCaughtUp);
              })
            }
          >
            <CheckCheck /> {t.notifications.markAllRead}
          </Button>
        )}
      </div>
      <div className="space-y-5">
        {groups.map(([label, list]) => (
          <section key={label}>
            <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</h2>
            <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
              {list.map((n) => {
                const Icon = iconFor(n.type);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() =>
                        start(async () => {
                          markLocal(n.id);
                          await openNotificationAction(surface, n.id);
                        })
                      }
                      className={cn(
                        "flex w-full items-start gap-3 text-left transition hover:bg-muted/60 active:bg-muted",
                        compact ? "px-3.5 py-3" : "px-4 py-3.5",
                        !n.read && "bg-primary/[0.03]",
                      )}
                    >
                      <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", TONES[n.tone])}>
                        <Icon className="size-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start gap-2">
                          <span className={cn("flex-1 text-[15px] leading-snug", n.read ? "font-medium text-foreground/85" : "font-semibold")}>{n.title}</span>
                          {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label={t.common.unread} />}
                        </span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-[13px] text-muted-foreground">{n.body}</span>}
                        <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          {n.childName && <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground/70">{n.childName}</span>}
                          {t.relative(new Date(n.createdAt))}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
