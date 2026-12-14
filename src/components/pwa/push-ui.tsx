"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { BellOff, BellRing, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { removePushAction, savePushAction, testPushAction } from "@/server/auth/push-actions";
import type { PwaApp } from "@/server/pwa/identity";
import { currentSubscription, dismissOffer, offerDismissed, permission, pushSupport, subscribe, unsubscribe } from "./push-client";

type Phase = "checking" | "ios-install" | "unsupported" | "blocked" | "off" | "on";
type Props = { app: PwaApp; pushKey: string; endpoint: string | null };

/**
 * Where this phone stands with alerts. A subscription the browser already holds is sent to the
 * school if the school doesn't have it (signed in again, or the browser renewed it), so alerts keep
 * coming without asking again.
 */
function usePush({ app, pushKey, endpoint }: Props) {
  const t = useT();
  const [phase, setPhase] = React.useState<Phase>("checking");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let gone = false;
    const timer = window.setTimeout(async () => {
      const support = pushSupport();
      if (support !== "ok") return void (!gone && setPhase(support));
      if (permission() === "denied") return void (!gone && setPhase("blocked"));
      const sub = permission() === "granted" ? await currentSubscription(app, pushKey).catch(() => null) : null;
      if (gone) return;
      if (sub && sub.endpoint !== endpoint) {
        const res = await savePushAction(app, sub.toJSON());
        if (!gone) setPhase(res.ok ? "on" : "off");
        return;
      }
      setPhase(sub ? "on" : "off");
    }, 0);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [app, pushKey, endpoint]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast.error(t.push.failed);
    } finally {
      setBusy(false);
    }
  };

  const turnOn = () =>
    run(async () => {
      const sub = await subscribe(app, pushKey);
      if (!sub) return setPhase(permission() === "denied" ? "blocked" : "off");
      const res = await savePushAction(app, sub.toJSON());
      if (!res.ok) return void toast.error(res.error.message);
      setPhase("on");
      toast.success(t.push.turnedOn);
    });

  const turnOff = () =>
    run(async () => {
      const res = await removePushAction(app);
      if (!res.ok) return void toast.error(res.error.message);
      await unsubscribe(app).catch(() => {});
      setPhase("off");
      toast.success(t.push.turnedOff);
    });

  const test = () =>
    run(async () => {
      const res = await testPushAction(app);
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(t.push.testSent);
    });

  return { phase, busy, turnOn, turnOff, test };
}

/** "This phone" on the alert settings screen: turn alerts on or off, and send a test alert. */
export function PushCard(props: Props) {
  const t = useT();
  const { phase, busy, turnOn, turnOff, test } = usePush(props);
  const on = phase === "on";
  const note = phase === "blocked" ? t.push.blocked : phase === "ios-install" ? t.push.iosInstall : phase === "unsupported" ? t.push.unsupported : null;
  const status = on ? (props.app === "family" ? t.push.onFamily : t.push.onTeacher) : props.app === "family" ? t.push.offFamily : t.push.offTeacher;

  return (
    <section>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.push.heading}</h2>
      <div data-testid="push-card" data-state={phase} className="rounded-2xl border bg-card p-3.5 shadow-soft">
        <div className="flex items-start gap-3">
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", on ? "bg-success-soft text-success" : note ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary")}>
            {note ? <BellOff className="size-[18px]" /> : <BellRing className="size-[18px]" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium">{t.push.title}</div>
            <p className={cn("text-[13px] leading-snug text-muted-foreground", phase === "checking" && "invisible")}>{note ?? status}</p>
          </div>
        </div>
        {phase === "off" && (
          <Button className="mt-3.5 w-full" size="lg" loading={busy} onClick={turnOn} data-testid="push-on">
            <BellRing /> {t.push.turnOn}
          </Button>
        )}
        {on && (
          <div className="mt-3.5 flex gap-2">
            <Button variant="outline" size="lg" className="flex-1" loading={busy} onClick={test} data-testid="push-test">
              <Smartphone /> {t.push.test}
            </Button>
            <Button variant="ghost" size="lg" className="text-danger" disabled={busy} onClick={turnOff} data-testid="push-off">
              {t.push.turnOff}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Mounted in the app's layout: keeps this phone's subscription with the school, and on the home
 * screen offers to turn alerts on (once; "Not now" asks again after 30 days).
 */
export function PushSync(props: Props) {
  const t = useT();
  const path = usePathname();
  const { phase, busy, turnOn } = usePush(props);
  const [hidden, setHidden] = React.useState(true);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setHidden(offerDismissed(props.app)), 0);
    return () => window.clearTimeout(timer);
  }, [props.app]);

  if (phase !== "off" || hidden || path !== `/${props.app}`) return null;
  const later = () => {
    dismissOffer(props.app);
    setHidden(true);
  };
  return (
    <div data-testid="push-offer" className="relative mb-4 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.07] to-primary/[0.02] p-4 shadow-soft">
      <button type="button" onClick={later} aria-label={t.push.offerLater} className="absolute right-2.5 top-2.5 flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted active:scale-95">
        <X className="size-4" />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-soft">
          <BellRing className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">{t.push.offerTitle}</div>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{props.app === "family" ? t.push.offerFamily : t.push.offerTeacher}</p>
        </div>
      </div>
      <div className="mt-3.5 flex gap-2">
        <Button className="flex-1" loading={busy} onClick={turnOn} data-testid="push-offer-on">
          {t.push.offerYes}
        </Button>
        <Button variant="ghost" onClick={later}>
          {t.push.offerLater}
        </Button>
      </div>
    </div>
  );
}
