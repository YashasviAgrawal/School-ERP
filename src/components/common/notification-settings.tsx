"use client";

import * as React from "react";
import { toast } from "sonner";
import { Award, CalendarCheck, CalendarDays, Inbox, Megaphone, NotebookPen, Wallet, type LucideIcon } from "lucide-react";
import { Switch } from "@/components/ui/checkbox";
import { savePreferencesAction } from "@/server/core/notifications/actions";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";
import { LanguageSwitch } from "@/components/common/language-switch";
import { PushCard } from "@/components/pwa/push-ui";

type Category = "attendance" | "diary" | "results" | "notices" | "requests" | "calendar" | "fees";

const CATEGORY: Record<Category, { icon: LucideIcon; tone: string; title: string; family: string; teacher: string; always?: string }> = {
  attendance: { icon: CalendarCheck, tone: "bg-success-soft text-success", title: "Attendance", family: "When your child is marked late, or a mark is corrected", teacher: "Attendance reminders", always: "Absence alerts always come through." },
  diary: { icon: NotebookPen, tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300", title: "Diary", family: "The evening homework digest", teacher: "Diary reminders" },
  results: { icon: Award, tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", title: "Results", family: "Test marks, exam results and report cards", teacher: "Marks sent back or published" },
  notices: { icon: Megaphone, tone: "bg-warning-soft text-warning", title: "Notices", family: "Notices from the school and teachers", teacher: "Notices from the office", always: "Urgent notices always come through." },
  requests: { icon: Inbox, tone: "bg-primary/10 text-primary", title: "Requests", family: "Replies and decisions on your requests", teacher: "New requests from parents, and reminders" },
  calendar: { icon: CalendarDays, tone: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300", title: "Calendar", family: "Date sheets, PTMs and events", teacher: "Date sheets and events" },
  fees: { icon: Wallet, tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", title: "Fees", family: "Due dates and reminders", teacher: "", always: "Receipts always come through." },
};

const FOR: Record<"family" | "teacher" | "admin", Category[]> = {
  family: ["attendance", "diary", "results", "notices", "requests", "calendar", "fees"],
  teacher: ["requests", "notices", "results", "calendar"],
  admin: ["requests", "notices", "results"],
};

/**
 * Which alerts buzz the phone, and the language they come in. Muting only stops the push:
 * everything still lands in the app's notifications.
 */
export function NotificationSettings({
  surface,
  initial,
  push,
}: {
  surface: "family" | "teacher" | "admin";
  initial: { language: "en" | "hi"; muted: string[] };
  /** this phone's alerts (the installed apps; absent when web push isn't set up) */
  push?: { key: string; endpoint: string | null };
}) {
  const t = useT();
  const [muted, setMuted] = React.useState(new Set(initial.muted));
  const [, start] = React.useTransition();

  const save = (next: { muted: Category[] }, undo: () => void, done: string) =>
    start(async () => {
      const res = await savePreferencesAction(surface, next);
      if (!res.ok) {
        undo();
        return void toast.error(res.error.message);
      }
      toast.success(done);
    });

  const flip = (c: Category, on: boolean) => {
    const before = new Set(muted);
    const after = new Set(muted);
    if (on) after.delete(c);
    else after.add(c);
    setMuted(after);
    save({ muted: [...after] as Category[] }, () => setMuted(before), on ? t.alerts.turnedOn(t.alerts[c].title) : t.alerts.turnedOff(t.alerts[c].title));
  };

  return (
    <div className="space-y-5">
      <LanguageSwitch surface={surface} initial={initial.language} />

      {push && surface !== "admin" && <PushCard app={surface} pushKey={push.key} endpoint={push.endpoint} />}

      <section>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.alerts.onPhone}</h2>
        <div className="divide-y rounded-2xl border bg-card shadow-soft">
          {FOR[surface].map((c) => {
            const k = CATEGORY[c];
            const on = !muted.has(c);
            return (
              <label key={c} className="flex cursor-pointer items-start gap-3 p-3.5">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", k.tone)}>
                  <k.icon className="size-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{t.alerts[c].title}</span>
                  <span className="block text-[13px] leading-snug text-muted-foreground">{surface === "family" ? t.alerts[c].family : t.alerts[c].teacher}</span>
                  {!on && t.alerts[c].always && <span className="mt-1 block text-xs font-medium text-warning">{t.alerts[c].always}</span>}
                </span>
                <Switch checked={on} onCheckedChange={(v) => flip(c, v)} aria-label={t.alerts.alertsFor(t.alerts[c].title)} className="mt-1.5" />
              </label>
            );
          })}
        </div>
        <p className="mt-2 px-1 text-xs text-muted-foreground">{t.alerts.offHint}</p>
      </section>
    </div>
  );
}
