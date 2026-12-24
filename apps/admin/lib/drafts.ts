"use client";
import * as React from "react";
import type { Draft } from "@erp/contracts";
import { drafts } from "./drafts-store";
import { useSession } from "./session";

/** How long after the last key press a draft is written. */
const WAIT_MS = 600;

/**
 * One form's draft: `found` is the draft in this browser when the form
 * opened (once per name), `save` keeps what is typed now (null: nothing to
 * keep), `drop` forgets it after saving or sending, or on Discard. A save
 * still waiting is written when the page closes or the tab is hidden.
 */
export function useDraft<T>(name: string | null) {
  const { me } = useSession();
  const who = me?.membershipId ?? null;
  const [found, setFound] = React.useState<{ key: string; draft: Draft<T> | null } | null>(null);
  const pending = React.useRef<{ who: string; name: string; data: T | null } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = name && who ? `${who}:${name}` : null;

  const flush = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (!p) return;
    void (p.data === null ? drafts.drop(p.who, p.name) : drafts.put(p.who, p.name, p.data));
  }, []);

  React.useEffect(() => {
    if (!name || !who) return;
    let live = true;
    void drafts.read<T>(who, name).then((draft) => live && setFound({ key: `${who}:${name}`, draft }));
    const hidden = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      live = false;
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      flush();
    };
  }, [name, who, flush]);

  const save = React.useCallback(
    (data: T | null) => {
      if (!name || !who) return;
      pending.current = { who, name, data };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, WAIT_MS);
    },
    [name, who, flush],
  );

  const drop = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    if (name && who) void drafts.drop(who, name);
  }, [name, who]);

  const ready = key !== null && found?.key === key;
  return { ready, found: ready ? (found?.draft ?? null) : null, save, drop };
}
