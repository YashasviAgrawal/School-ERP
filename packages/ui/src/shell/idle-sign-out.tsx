"use client";
import * as React from "react";
import { Clock3 } from "lucide-react";
import { Button } from "../components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/dialog";
import { IDLE_WRITE_MS, countdown, idleKey, idleState, markActive, readLastActive, sameIdleState, type IdleApp, type IdleState } from "../lib/idle";

export { markActive } from "../lib/idle";

const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Signs the person out after `minutes` without use. A minute before, it asks
 * "Still there?" with a countdown. Every tab of the panel shares one clock,
 * so working in one tab keeps the others open, and coming back to a panel
 * left long enough signs out straight away. Renders only the question.
 */
export function IdleSignOut({ app, minutes, onIdle }: { app: IdleApp; minutes: number; onIdle: () => void | Promise<void> }) {
  const idleMs = minutes * 60_000;
  const [state, setState] = React.useState<IdleState>({ phase: "active" });
  const last = React.useRef(0);
  const lastWrite = React.useRef(0);
  const asking = React.useRef(false);
  const fired = React.useRef(false);
  const onIdleRef = React.useRef(onIdle);
  React.useEffect(() => {
    onIdleRef.current = onIdle;
  }, [onIdle]);

  const fire = React.useCallback(() => {
    if (fired.current) return;
    fired.current = true;
    asking.current = false;
    setState({ phase: "expired" });
    void onIdleRef.current();
  }, []);

  const check = React.useCallback(() => {
    if (fired.current) return;
    const now = Date.now();
    const shared = readLastActive(app, now);
    if (shared !== null && shared > last.current) last.current = shared;
    const next = idleState(last.current, now, idleMs);
    asking.current = next.phase === "warning";
    if (next.phase === "expired") return fire();
    setState((prev) => (sameIdleState(prev, next) ? prev : next));
  }, [app, idleMs, fire]);

  const touch = React.useCallback(
    (force: boolean) => {
      const now = Date.now();
      last.current = now;
      if (force || now - lastWrite.current >= IDLE_WRITE_MS) {
        lastWrite.current = now;
        markActive(app, now);
      }
    },
    [app],
  );

  const stay = React.useCallback(() => {
    if (fired.current) return;
    touch(true);
    asking.current = false;
    setState({ phase: "active" });
  }, [touch]);

  React.useEffect(() => {
    // the shared time wins on load: a panel left open past the limit signs out now
    const shared = readLastActive(app);
    if (shared === null) touch(true);
    else last.current = Math.max(last.current, shared);
    check();

    // while the question is up, only an answer counts (a nudge of the mouse shouldn't dismiss it unseen)
    const onActivity = () => {
      if (!asking.current && !fired.current) touch(false);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === idleKey(app)) check();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    for (const t of ACTIVITY) window.addEventListener(t, onActivity, { passive: true, capture: true });
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 1000);
    return () => {
      for (const t of ACTIVITY) window.removeEventListener(t, onActivity, { capture: true });
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [app, check, touch]);

  const open = state.phase === "warning";
  const secondsLeft = state.phase === "warning" ? state.secondsLeft : 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) stay();
      }}
    >
      <DialogContent hideClose className="max-w-sm text-center" aria-describedby="idle-sign-out-body">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-warning-soft text-warning">
          <Clock3 className="size-6" />
        </div>
        <DialogHeader className="pr-0">
          <DialogTitle>Still there?</DialogTitle>
          <DialogDescription id="idle-sign-out-body">
            The panel hasn&apos;t been used for a while, so for safety you&apos;ll be signed out in{" "}
            <span role="timer" className="font-semibold tabular-nums text-foreground">
              {countdown(secondsLeft)}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" onClick={fire}>
            Sign out now
          </Button>
          <Button onClick={stay} autoFocus>
            Stay signed in
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
