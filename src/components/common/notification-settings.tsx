"use client";

import * as React from "react";
import { toast } from "sonner";
import { Award, CalendarCheck, CalendarDays, Inbox, Megaphone, NotebookPen, type LucideIcon } from "lucide-react";
import { Switch } from "@/components/ui/checkbox";
import { savePreferencesAction } from "@/server/core/notifications/actions";
import { cn } from "@/lib/utils";

type Category = "attendance" | "diary" | "results" | "notices" | "requests" | "calendar";

const CATEGORY: Record<Category, { icon: LucideIcon; tone: string; title: string; family: string; teacher: string; always?: string }> = {
  attendance: { icon: CalendarCheck, tone: "bg-success-soft text-success", title: "Attendance", family: "When your child is marked late, or a mark is corrected", teacher: "Attendance reminders", always: "Absence alerts always come through." },
  diary: { icon: NotebookPen, tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300", title: "Diary", family: "The evening homework digest", teacher: "Diary reminders" },
  results: { icon: Award, tone: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", title: "Results", family: "Test marks, exam results and report cards", teacher: "Marks sent back or published" },
  notices: { icon: Megaphone, tone: "bg-warning-soft text-warning", title: "Notices", family: "Notices from the school and teachers", teacher: "Notices from the office", always: "Urgent notices always come through." },
  requests: { icon: Inbox, tone: "bg-primary/10 text-primary", title: "Requests", family: "Replies and decisions on your requests", teacher: "New requests from parents, and reminders" },
  calendar: { icon: CalendarDays, tone: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300", title: "Calendar", family: "Date sheets, PTMs and events", teacher: "Date sheets and events" },
};

const FOR: Record<"family" | "teacher" | "admin", Category[]> = {
  family: ["attendance", "diary", "results", "notices", "requests", "calendar"],
  teacher: ["requests", "notices", "results", "calendar"],
  admin: ["requests", "notices", "results"],
};

/**
 * Which alerts buzz the phone, and the language they come in. Muting only stops the push:
 * everything still lands in the app's notifications.
 */
export function NotificationSettings({ surface, initial }: { surface: "family" | "teacher" | "admin"; initial: { language: "en" | "hi"; muted: string[] } }) {
  const [muted, setMuted] = React.useState(new Set(initial.muted));
  const [language, setLanguage] = React.useState(initial.language);
  const [, start] = React.useTransition();

  const save = (next: { language?: "en" | "hi"; muted?: Category[] }, undo: () => void, done: string) =>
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
    save({ muted: [...after] as Category[] }, () => setMuted(before), on ? `${CATEGORY[c].title} alerts on` : `${CATEGORY[c].title} alerts off`);
  };

  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Language of alerts</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Language">
          {[
            { v: "en" as const, label: "English", sample: surface === "family" ? "Aarav is marked absent today" : "New leave request for Aarav" },
            { v: "hi" as const, label: "हिन्दी", sample: surface === "family" ? "आरव आज अनुपस्थित हैं" : "आरव के लिए नया छुट्टी अनुरोध" },
          ].map((o) => (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={language === o.v}
              onClick={() => {
                if (language === o.v) return;
                const before = language;
                setLanguage(o.v);
                save({ language: o.v }, () => setLanguage(before), o.v === "hi" ? "अब सूचनाएँ हिन्दी में आएँगी" : "Alerts will come in English");
              }}
              className={cn("rounded-2xl border p-3.5 text-left transition active:scale-[0.98]", language === o.v ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card")}
            >
              <span className="block text-base font-semibold">{o.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{o.sample}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 px-1 text-xs text-muted-foreground">Alerts and SMS come in this language. Notices are shown as the school wrote them.</p>
      </section>

      <section>
        <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Alerts on this phone</h2>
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
                  <span className="block text-[15px] font-medium">{k.title}</span>
                  <span className="block text-[13px] leading-snug text-muted-foreground">{surface === "family" ? k.family : k.teacher}</span>
                  {!on && k.always && <span className="mt-1 block text-xs font-medium text-warning">{k.always}</span>}
                </span>
                <Switch checked={on} onCheckedChange={(v) => flip(c, v)} aria-label={`${k.title} alerts`} className="mt-1.5" />
              </label>
            );
          })}
        </div>
        <p className="mt-2 px-1 text-xs text-muted-foreground">Turning an alert off only stops the buzz. You&apos;ll still find everything under Notifications in the app.</p>
      </section>
    </div>
  );
}
