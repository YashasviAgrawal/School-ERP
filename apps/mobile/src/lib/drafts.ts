import { type Draft, createDrafts } from "@erp/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { deviceKv } from "./device-kv";
import { useSession } from "./session";

/** What people typed and haven't sent, kept on this phone. */
export const drafts = createDrafts(deviceKv);

/** How long after the last key press a draft is written. */
const WAIT_MS = 600;

/**
 * One form's draft: `found` is the draft on the phone when the form opened
 * (once per name, as soon as the signed-in person is known), `save` keeps
 * what is typed now (null: nothing to keep), `drop` forgets it after sending
 * or on Discard. A save still waiting is written when the screen closes or
 * the app goes to the background.
 */
export function useDraft<T>(name: string | null) {
  const { me } = useSession();
  const who = me?.membershipId ?? null;
  const key = name && who ? `${who}:${name}` : null;
  const [found, setFound] = useState<{ key: string; draft: Draft<T> | null } | null>(null);
  const pending = useRef<{ who: string; name: string; data: T | null } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (!p) return;
    void (p.data === null ? drafts.drop(p.who, p.name) : drafts.put(p.who, p.name, p.data));
  }, []);

  useEffect(() => {
    if (!name || !who) return;
    let live = true;
    void drafts.read<T>(who, name).then((draft) => live && setFound({ key: `${who}:${name}`, draft }));
    const app = AppState.addEventListener("change", (s) => s !== "active" && flush());
    // a browser tab closing
    const web = Platform.OS === "web" && typeof window !== "undefined" ? window : null;
    web?.addEventListener("pagehide", flush);
    return () => {
      live = false;
      app.remove();
      web?.removeEventListener("pagehide", flush);
      flush();
    };
  }, [name, who, flush]);

  const save = useCallback(
    (data: T | null) => {
      if (!name || !who) return;
      pending.current = { who, name, data };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, WAIT_MS);
    },
    [name, who, flush],
  );

  const drop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    if (name && who) void drafts.drop(who, name);
  }, [name, who]);

  const ready = key !== null && found?.key === key;
  return { ready, found: ready ? (found?.draft ?? null) : null, save, drop };
}
