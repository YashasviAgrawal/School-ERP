"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, ChevronRight, Delete, Fingerprint, KeyRound, Lock, LockKeyhole, LockOpen, ShieldCheck } from "lucide-react";
import { platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { useT } from "@/lib/i18n/client";
import { pinProblem, PIN_LENGTH } from "@/lib/pin";
import { cn } from "@/lib/utils";
import {
  fingerprintOffAction,
  fingerprintSetupAction,
  fingerprintSetupOptionsAction,
  fingerprintUnlockAction,
  fingerprintUnlockOptionsAction,
  forgotPinAction,
  lockNowAction,
  removePinAction,
  setPinAction,
  skipPinAction,
  unlockAction,
} from "@/server/auth/pin-actions";
import type { ActionError } from "@/lib/action";

/**
 * The app lock's screens (doc, login methods: "4-digit app PIN or fingerprint
 * after the first login"): a large keypad that works one-handed on a cheap
 * phone, the lock screen, setting a PIN, and the App lock row under More.
 */

type Surface = "teacher" | "family";

/* ----------------------------------------------------------------------- */
/* Fingerprint (WebAuthn with the phone's own sensor)                         */
/* ----------------------------------------------------------------------- */

/** Whether this phone has a fingerprint (or face) sensor the browser can use. */
function useFingerprintSensor() {
  const [ok, setOk] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    platformAuthenticatorIsAvailable()
      .then((v) => live && setOk(v))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

/** The person closing the sensor's prompt is not an error worth a message. */
const cancelled = (e: unknown) => e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError");

async function enrolFingerprint(surface: Surface): Promise<"on" | "cancelled" | "failed"> {
  const opts = await fingerprintSetupOptionsAction(surface);
  if (!opts.ok) return "failed";
  try {
    const credential = await startRegistration({ optionsJSON: opts.data });
    const r = await fingerprintSetupAction(surface, credential);
    return r.ok ? "on" : "failed";
  } catch (e) {
    return cancelled(e) ? "cancelled" : "failed";
  }
}

/* ----------------------------------------------------------------------- */
/* Keypad                                                                    */
/* ----------------------------------------------------------------------- */

export function PinPad({
  value,
  onChange,
  onComplete,
  disabled,
  error,
  shake = 0,
  corner,
}: {
  /** the bottom-left key: the fingerprint, where there is one */
  corner?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  error?: boolean;
  /** bump to shake the dots (a wrong PIN) */
  shake?: number;
}) {
  const t = useT();
  const press = React.useCallback(
    (d: string) => {
      if (disabled || value.length >= PIN_LENGTH) return;
      const v = value + d;
      onChange(v);
      if (v.length === PIN_LENGTH) onComplete?.(v);
    },
    [disabled, value, onChange, onComplete],
  );
  const back = React.useCallback(() => !disabled && onChange(value.slice(0, -1)), [disabled, value, onChange]);

  // a keyboard works too (tablets, desktops)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, back]);

  return (
    <div className="flex flex-col items-center">
      <div key={shake} role="status" aria-label={t.lock.entered(value.length)} className={cn("flex gap-5 py-2", shake > 0 && "animate-shake")} data-testid="pin-dots">
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={cn(
              "size-4 rounded-full border-2 transition-all duration-150",
              i < value.length ? (error ? "scale-110 border-danger bg-danger" : "scale-110 border-primary bg-primary") : error ? "border-danger/60" : "border-muted-foreground/35",
              disabled && i < value.length && "animate-pulse",
            )}
          />
        ))}
      </div>
      <div role="group" aria-label={t.lock.keypad} className="mt-8 grid grid-cols-3 gap-x-7 gap-y-4">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Key key={d} onClick={() => press(d)} disabled={disabled}>
            {d}
          </Key>
        ))}
        {corner ?? <span />}
        <Key onClick={() => press("0")} disabled={disabled}>
          0
        </Key>
        <Key onClick={back} disabled={disabled || !value} label={t.lock.del} plain>
          <Delete className="size-6" />
        </Key>
      </div>
    </div>
  );
}

function Key({ children, onClick, disabled, label, plain }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; label?: string; plain?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "flex size-[72px] select-none items-center justify-center rounded-full text-[28px] font-medium tabular-nums transition active:scale-95 disabled:opacity-40",
        plain ? "text-muted-foreground hover:bg-muted active:bg-muted" : "bg-muted/70 hover:bg-muted active:bg-primary/15",
      )}
    >
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------------- */
/* Lock screen                                                               */
/* ----------------------------------------------------------------------- */

export function UnlockForm({ surface, next, fingerprint }: { surface: Surface; next?: string; fingerprint?: boolean }) {
  const t = useT();
  const [pin, setPin] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);
  const [shake, setShake] = React.useState(0);
  const [out, setOut] = React.useState(false);
  const [forgot, setForgot] = React.useState(false);
  const [pending, start] = React.useTransition();
  const sensor = useFingerprintSensor();
  const useFinger = !!fingerprint && sensor;

  const refused = (e: ActionError) => {
    setPin("");
    setShake((n) => n + 1);
    const left = (e.details as { triesLeft?: number } | undefined)?.triesLeft;
    if (e.code === "PIN_WRONG" && left) setMsg(t.lock.wrong(left));
    else if (e.code === "FINGERPRINT_FAILED" && left) setMsg(t.lock.fingerWrong(left));
    else if (e.code.startsWith("FINGERPRINT_")) setMsg(t.lock.fingerFailed);
    else if (e.code === "PIN_LOCKED_OUT" || e.code === "UNAUTHENTICATED") {
      setOut(true);
      setMsg(t.lock.lockedOut);
    } else setMsg(e.message);
  };

  const submit = (v: string) =>
    start(async () => {
      const r = await unlockAction(surface, v, next);
      if (r && !r.ok) refused(r.error);
    });

  const finger = React.useCallback(
    () =>
      start(async () => {
        const opts = await fingerprintUnlockOptionsAction(surface);
        if (!opts.ok) return refused(opts.error);
        let credential;
        try {
          credential = await startAuthentication({ optionsJSON: opts.data });
        } catch (e) {
          // closed the prompt, or no finger: the PIN pad is right here
          if (!cancelled(e)) setMsg(t.lock.fingerFailed);
          return;
        }
        const r = await fingerprintUnlockAction(surface, credential, next);
        if (r && !r.ok) refused(r.error);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `refused` only sets state
    [surface, next, t],
  );

  // with a fingerprint set up, the sensor is asked as soon as the lock screen opens
  const asked = React.useRef(false);
  React.useEffect(() => {
    if (!useFinger || asked.current) return;
    asked.current = true;
    finger();
  }, [useFinger, finger]);

  if (out)
    return (
      <div className="mt-10 flex flex-col items-center text-center" data-testid="pin-locked-out">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-danger-soft text-danger">
          <Lock className="size-7" />
        </span>
        <p className="mt-4 max-w-xs text-[15px] font-medium">{msg}</p>
        <Button asChild size="xl" className="mt-6 w-full max-w-xs">
          <a href={`/${surface}/login`}>{t.lock.signIn}</a>
        </Button>
      </div>
    );

  return (
    <div className="flex flex-col items-center">
      <PinPad
        value={pin}
        onChange={(v) => {
          setPin(v);
          if (v) setMsg(null);
        }}
        onComplete={submit}
        disabled={pending}
        error={!!msg}
        shake={shake}
        corner={
          useFinger ? (
            <Key onClick={finger} disabled={pending} label={t.lock.fingerKey} plain>
              <Fingerprint className="size-8 text-primary" />
            </Key>
          ) : undefined
        }
      />
      <p aria-live="polite" className="mt-5 min-h-5 text-center text-sm font-medium text-danger">
        {msg}
      </p>
      <button type="button" onClick={() => setForgot(true)} className="mt-2 h-10 rounded-full px-4 text-sm font-medium text-primary transition hover:bg-primary/10">
        {t.lock.forgot}
      </button>
      <ConfirmDialog
        open={forgot}
        onOpenChange={setForgot}
        title={t.lock.forgotTitle}
        description={t.lock.forgotText}
        confirmLabel={t.lock.forgotGo}
        icon={<KeyRound className="size-5" />}
        onConfirm={() => forgotPinAction(surface)}
      />
    </div>
  );
}

/* ----------------------------------------------------------------------- */
/* Setting a PIN: enter, then the same again                                 */
/* ----------------------------------------------------------------------- */

export function PinSetupFlow({ surface, onDone, compact }: { surface: Surface; onDone: (lockAfterMinutes: number) => void; compact?: boolean }) {
  const t = useT();
  const [step, setStep] = React.useState<"enter" | "confirm">("enter");
  const [first, setFirst] = React.useState("");
  const [pin, setPin] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);
  const [shake, setShake] = React.useState(0);
  const [pending, start] = React.useTransition();

  const fail = (text: string, back = false) => {
    setMsg(text);
    setPin("");
    setShake((n) => n + 1);
    if (back) {
      setStep("enter");
      setFirst("");
    }
  };

  const complete = (v: string) => {
    if (step === "enter") {
      const problem = pinProblem(v);
      if (problem) return fail(t.lock.problem[problem]);
      setFirst(v);
      setPin("");
      setMsg(null);
      setStep("confirm");
      return;
    }
    if (v !== first) return fail(t.lock.mismatch, true);
    start(async () => {
      const r = await setPinAction(surface, v);
      if (r.ok) onDone(r.data.lockAfterMinutes);
      else fail(r.error.code in t.lock.problem ? t.lock.problem[r.error.code as keyof typeof t.lock.problem] : r.error.message, true);
    });
  };

  return (
    <div className="flex flex-col items-center text-center" data-testid="pin-setup">
      <h2 key={step} className={cn("font-semibold tracking-tight motion-safe:animate-slide-up", compact ? "text-lg" : "text-2xl")}>
        {step === "enter" ? t.lock.setTitle : t.lock.confirmTitle}
      </h2>
      <p className={cn("mt-2 max-w-xs text-sm text-muted-foreground", step !== "enter" && "invisible")}>{t.lock.setHint}</p>
      <div className={compact ? "mt-5" : "mt-8"}>
        <PinPad
          value={pin}
          onChange={(v) => {
            setPin(v);
            if (v) setMsg(null);
          }}
          onComplete={complete}
          disabled={pending}
          error={!!msg}
          shake={shake}
        />
      </div>
      <p aria-live="polite" className="mt-4 min-h-5 max-w-xs text-sm font-medium text-danger">
        {msg}
      </p>
    </div>
  );
}

/** The offer after signing in: set a PIN now, or "Not now". */
export function PinOffer({ surface, next }: { surface: Surface; next: string }) {
  const t = useT();
  const router = useRouter();
  const [done, setDone] = React.useState<number | null>(null);
  const [skipping, start] = React.useTransition();
  const sensor = useFingerprintSensor();
  if (done != null)
    return (
      <div className="mt-16 flex flex-col items-center text-center motion-safe:animate-slide-up" data-testid="pin-set">
        <span className="flex size-16 items-center justify-center rounded-full bg-success text-white shadow-lifted">
          <Check className="size-8" strokeWidth={3} />
        </span>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">{t.lock.setDone}</h2>
        <p className="mt-2 max-w-xs text-sm text-muted-foreground">{t.lock.setDoneHint(done)}</p>
        {sensor && <FingerprintAsk surface={surface} />}
        <Button size="xl" className={cn("w-full max-w-xs", sensor ? "mt-4" : "mt-8")} onClick={() => router.replace(next)} autoFocus>
          {t.tour.next}
          <ChevronRight className="size-5" />
        </Button>
      </div>
    );
  return (
    <>
      <PinSetupFlow surface={surface} onDone={setDone} />
      <button
        type="button"
        disabled={skipping}
        onClick={() => start(async () => void (await skipPinAction(surface, next)))}
        className="mx-auto mt-2 h-10 rounded-full px-5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        {t.lock.notNow}
      </button>
    </>
  );
}

/** Right after the PIN is set, on a phone with a sensor: "Open the app with your fingerprint too?" */
function FingerprintAsk({ surface }: { surface: Surface }) {
  const t = useT();
  const [on, setOn] = React.useState(false);
  const [pending, start] = React.useTransition();
  const ask = () =>
    start(async () => {
      const r = await enrolFingerprint(surface);
      if (r === "on") setOn(true);
      else if (r === "failed") toast.error(t.lock.fingerFailed);
    });
  return (
    <div className="mt-8 w-full max-w-xs rounded-2xl border bg-card p-4 text-left shadow-soft" data-testid="finger-ask">
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", on ? "bg-success-soft text-success" : "bg-primary/10 text-primary")}>
          {on ? <Check className="size-5" strokeWidth={3} /> : <Fingerprint className="size-5" />}
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-medium">{on ? t.lock.fingerDone : t.lock.fingerAsk}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">{on ? t.lock.fingerDoneHint : t.lock.fingerAskHint}</p>
        </div>
      </div>
      {!on && (
        <Button variant="outline" size="lg" className="mt-3 w-full" disabled={pending} onClick={ask}>
          <Fingerprint /> {t.lock.finger}
        </Button>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- */
/* More: App lock                                                            */
/* ----------------------------------------------------------------------- */

export function AppLockRow({ surface, on, fingerprint, minutes }: { surface: Surface; on: boolean; fingerprint?: boolean; minutes: number }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"menu" | "set">("menu");
  const [pending, start] = React.useTransition();
  const [confirmOff, setConfirmOff] = React.useState(false);
  const sensor = useFingerprintSensor();
  const status = fingerprint ? t.lock.rowOnFinger(minutes) : t.lock.rowOn(minutes);

  const fingerOn = () =>
    start(async () => {
      const r = await enrolFingerprint(surface);
      if (r === "on") {
        toast.success(t.lock.fingerDone, { description: t.lock.fingerDoneHint });
        router.refresh();
      } else if (r === "failed") toast.error(t.lock.fingerFailed);
    });
  const fingerOff = () =>
    start(async () => {
      const r = await fingerprintOffAction(surface);
      if (r.ok) {
        toast.success(t.lock.fingerOffDone);
        router.refresh();
      }
    });

  const openSheet = () => {
    setMode(on ? "menu" : "set");
    setOpen(true);
  };

  return (
    <>
      <button type="button" onClick={openSheet} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition active:bg-muted" data-testid="app-lock-row">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", on ? "bg-success-soft text-success" : "bg-muted text-foreground/80")}>
          {on ? <LockKeyhole className="size-5" /> : <LockOpen className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{t.lock.row}</div>
          <div className="truncate text-[13px] text-muted-foreground">{on ? status : t.lock.rowOff}</div>
        </div>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="mx-auto max-w-[480px]" aria-describedby={undefined}>
          <div className="px-5 pb-6 pt-2">
            {mode === "set" ? (
              <>
                <SheetTitle className="sr-only">{t.lock.setTitle}</SheetTitle>
                <PinSetupFlow
                  surface={surface}
                  compact
                  onDone={(m) => {
                    setOpen(false);
                    toast.success(t.lock.setDone, { description: t.lock.setDoneHint(m) });
                    router.refresh();
                  }}
                />
              </>
            ) : (
              <>
                <SheetTitle className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-success" /> {t.lock.row}
                </SheetTitle>
                <p className="mt-1 text-sm text-muted-foreground">{status}</p>
                <div className="mt-4 grid gap-2">
                  <Button variant="outline" size="lg" className="justify-start" onClick={() => setMode("set")}>
                    <KeyRound /> {t.lock.change}
                  </Button>
                  {fingerprint ? (
                    <Button variant="outline" size="lg" className="justify-start" disabled={pending} onClick={fingerOff}>
                      <Fingerprint /> {t.lock.fingerOff}
                    </Button>
                  ) : (
                    sensor && (
                      <Button variant="outline" size="lg" className="justify-start" disabled={pending} onClick={fingerOn}>
                        <Fingerprint /> {t.lock.fingerOn}
                      </Button>
                    )
                  )}
                  <Button variant="outline" size="lg" className="justify-start" disabled={pending} onClick={() => start(async () => void (await lockNowAction(surface)))}>
                    <Lock /> {t.lock.lockNow}
                  </Button>
                  <Button variant="outline" size="lg" className="justify-start text-danger" onClick={() => setConfirmOff(true)}>
                    <LockOpen /> {t.lock.turnOff}
                  </Button>
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        title={t.lock.turnOff}
        description={t.lock.rowOff}
        confirmLabel={t.lock.turnOff}
        tone="danger"
        onConfirm={async () => {
          const r = await removePinAction(surface);
          if (r.ok) {
            setOpen(false);
            toast.success(t.lock.turnOffDone);
            router.refresh();
          }
          return r;
        }}
      />
    </>
  );
}

/**
 * Back to the app after a while away: reload, so the server shows the PIN pad
 * before anything else (the page behind it may hold a child's details).
 */
export function LockWatcher({ minutes }: { minutes: number }) {
  React.useEffect(() => {
    let hiddenAt: number | null = null;
    const onChange = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt != null && Date.now() - hiddenAt >= minutes * 60_000) window.location.reload();
      else hiddenAt = null;
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [minutes]);
  return null;
}
