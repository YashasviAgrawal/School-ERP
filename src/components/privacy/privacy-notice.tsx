"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Ban, ClipboardList, Eye, Landmark, Lock, Mail, Phone, Scale, Server, ShieldCheck, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { acknowledgePrivacyAction } from "@/server/core/privacy/actions";
import { logoutAction } from "@/server/auth/actions";
import type { NoticeLanguage, PrivacyNotice } from "@/server/core/privacy/notice";

const ICONS = [Landmark, ClipboardList, Target, Ban, Eye, Server, Scale];
const TONES = [
  "bg-primary/10 text-primary",
  "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "bg-warning-soft text-warning",
  "bg-danger-soft text-danger",
  "bg-info-soft text-info",
  "bg-success-soft text-success",
  "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
];

const COPY = {
  en: {
    read: "You read this notice on",
    later: "You can read this again any time from More, then Privacy notice.",
    back: "Back",
    signOut: "Not now, sign out",
    updated: "Version",
  },
  hi: {
    read: "आपने यह सूचना पढ़ी:",
    later: "आप इसे कभी भी 'और' में 'गोपनीयता सूचना' से दोबारा पढ़ सकते हैं।",
    back: "वापस",
    signOut: "अभी नहीं, साइन आउट करें",
    updated: "संस्करण",
  },
} as const;

export function PrivacyNoticeView({
  notices,
  initialLanguage,
  mode,
  acknowledgedAt,
}: {
  notices: Record<NoticeLanguage, PrivacyNotice>;
  initialLanguage: NoticeLanguage;
  mode: "accept" | "read";
  acknowledgedAt: string | null;
}) {
  const [lang, setLang] = useState<NoticeLanguage>(initialLanguage);
  const [pending, start] = useTransition();
  const router = useRouter();
  const n = notices[lang];
  const t = COPY[lang];

  const accept = () =>
    start(async () => {
      const res = await acknowledgePrivacyAction(n.version);
      if (res && !res.ok) {
        toast.error(res.error.message);
        router.refresh();
      }
    });

  const readOn = acknowledgedAt
    ? new Date(acknowledgedAt).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })
    : null;

  return (
    <div lang={lang}>
      <div className="flex items-center justify-between gap-3 pt-1">
        {mode === "read" ? (
          <Link href="/family/more" className="-ml-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground">
            <ArrowLeft className="size-4" /> {t.back}
          </Link>
        ) : (
          <span />
        )}
        <div role="group" aria-label="Language" className="flex rounded-full border bg-muted p-0.5 text-[13px] font-medium">
          {(["en", "hi"] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
              className={cn("rounded-full px-3 py-1 transition", lang === l ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground")}
            >
              {l === "en" ? "English" : "हिन्दी"}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <ShieldCheck className="size-7" />
      </div>
      <h1 className="mt-4 text-[26px] font-semibold leading-tight tracking-tight">{n.title}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{n.intro}</p>

      <div className="mt-6 space-y-3">
        {n.sections.map((s, i) => {
          const Icon = ICONS[i % ICONS.length];
          return (
            <section key={s.heading} className="rounded-2xl border bg-card p-4 shadow-soft">
              <div className="flex items-center gap-3">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", TONES[i % TONES.length])}>
                  <Icon className="size-[18px]" />
                </span>
                <h2 className="text-[15px] font-semibold">{s.heading}</h2>
              </div>
              <ul className="mt-3 space-y-2 pl-1">
                {s.points.map((p) => (
                  <li key={p} className="flex gap-2.5 text-[14px] leading-relaxed text-foreground/85">
                    <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <section className="rounded-2xl border bg-card p-4 shadow-soft">
          <h2 className="text-[15px] font-semibold">{n.contactHeading}</h2>
          <div className="mt-2 divide-y">
            {n.contacts.map((c) => (
              <div key={c.school} className="py-2.5">
                <div className="text-sm font-medium">{c.school}</div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  {c.phone && (
                    <a href={`tel:${c.phone.replace(/\s+/g, "")}`} className="flex items-center gap-1.5 text-primary">
                      <Phone className="size-3.5" /> {c.phone}
                    </a>
                  )}
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 text-primary">
                      <Mail className="size-3.5" /> {c.email}
                    </a>
                  )}
                  {!c.phone && !c.email && <span>School office</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
        <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-muted-foreground">
          <Lock className="size-3" /> {t.updated} {n.version}
        </p>
      </div>

      {mode === "accept" ? (
        <div className="sticky bottom-0 -mx-5 mt-6 border-t bg-background/90 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <Button size="xl" className="w-full" loading={pending} onClick={accept}>
            {n.accept}
          </Button>
          <p className="mt-2 text-center text-xs text-muted-foreground">{t.later}</p>
          <button type="button" onClick={() => void logoutAction("family")} className="mx-auto mt-1 block px-2 py-1 text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
            {t.signOut}
          </button>
        </div>
      ) : (
        readOn && (
          <div className="mt-6 flex items-center gap-2.5 rounded-2xl bg-success-soft px-4 py-3 text-sm text-success">
            <ShieldCheck className="size-4 shrink-0" /> {t.read} {readOn}
          </div>
        )
      )}
    </div>
  );
}
