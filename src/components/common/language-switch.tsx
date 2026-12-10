"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { savePreferencesAction } from "@/server/core/notifications/actions";
import { translator, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SAMPLE = {
  family: { en: "Aarav is marked absent today", hi: "आरव आज अनुपस्थित हैं" },
  teacher: { en: "New leave request for Aarav", hi: "आरव के लिए नया छुट्टी अनुरोध" },
  admin: { en: "New leave request for Aarav", hi: "आरव के लिए नया छुट्टी अनुरोध" },
};

/**
 * English or हिन्दी (doc: "English and Hindi from day one, switchable on the
 * profile screen"). In the teacher and parent apps it changes the whole app as
 * well as alerts and SMS; the office panel stays in English.
 */
export function LanguageSwitch({ surface, initial, className }: { surface: "family" | "teacher" | "admin"; initial: Lang; className?: string }) {
  const router = useRouter();
  const [language, setLanguage] = React.useState<Lang>(initial);
  const [pending, start] = React.useTransition();
  const appToo = surface !== "admin";
  const t = translator(appToo ? language : "en");

  const pick = (v: Lang) => {
    if (v === language || pending) return;
    const before = language;
    setLanguage(v);
    start(async () => {
      const res = await savePreferencesAction(surface, { language: v });
      if (!res.ok) {
        setLanguage(before);
        return void toast.error(res.error.message);
      }
      const next = translator(v);
      toast.success(appToo ? next.language.saved : v === "hi" ? "अब सूचनाएँ हिन्दी में आएँगी" : "Alerts will come in English");
      router.refresh();
    });
  };

  return (
    <section className={className}>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{appToo ? t.language.title : "Language of alerts"}</h2>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.language.title}>
        {(["en", "hi"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            lang={v}
            aria-checked={language === v}
            onClick={() => pick(v)}
            className={cn("rounded-2xl border p-3.5 text-left transition active:scale-[0.98]", language === v ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-card")}
          >
            <span className="block text-base font-semibold">{v === "en" ? "English" : "हिन्दी"}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{SAMPLE[surface][v]}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 px-1 text-xs text-muted-foreground">{appToo ? t.language.hint : t.language.alertsOnly}</p>
    </section>
  );
}
