import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { api, session } from "./api";
import { connection, useConnection } from "./connection";
import { deviceKv } from "./device-kv";
import { drafts } from "./drafts";
import { createCopies, createOutbox, type OutboxItem } from "./offline-core";
import { useSession } from "./session";

/** Copies of what this person last loaded, for opening registers and mark sheets with no signal. */
export const copies = createCopies(deviceKv);

/** Saves that couldn't reach the school yet: sent as they were made, when the phone is back online. */
export const outbox = createOutbox(
  deviceKv,
  (item) => api.put(item.path, item.body, { idempotencyKey: item.key }),
  undefined,
  // the key of the screen's own attempt, so a save that reached the school before the signal dropped isn't done twice
  (item) => api.keyFor("PUT", item.path, item.body),
);

/** The signed-in membership: copies and saves belong to it. */
export function owner() {
  const s = session.getState();
  return s.status === "signed_in" ? s.me.membershipId : null;
}

/** This person's saves still on the phone, oldest first. */
export function useOutbox() {
  const state = useSyncExternalStore(outbox.subscribe, outbox.getState, outbox.getState);
  const { me } = useSession();
  const mine = me ? state.items.filter((i) => i.owner === me.membershipId) : [];
  return {
    items: mine,
    waiting: mine.filter((i) => i.status === "waiting"),
    failed: mine.filter((i) => i.status === "failed"),
    sending: state.sending,
    ready: state.ready,
  };
}

/** The save waiting for one register or mark sheet, if any. */
export function useOutboxItem(path: string | null): OutboxItem | null {
  const { items } = useOutbox();
  return path ? (items.find((i) => i.path === path) ?? null) : null;
}

/** Sections whose register for today is saved on the phone, waiting to go. */
export function useRegistersOnPhone(today: string) {
  const { items } = useOutbox();
  const end = `/${today}`;
  return new Set(items.filter((i) => i.kind === "register" && i.path.endsWith(end)).map((i) => i.path.split("/")[3]!));
}

/** When a save for this path reaches the school (the screen showing it loads the school's copy and says so). */
export function useWhenSent(path: string | null, fn: (item: OutboxItem) => void) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => (path ? outbox.onSent((item) => item.path === path && latest.current(item)) : undefined), [path]);
}

/** When any save of these kinds reaches the school (a list of registers loads again). */
export function useWhenAnySent(kinds: OutboxItem["kind"][], fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  const key = kinds.join(",");
  useEffect(() => outbox.onSent((item) => key.split(",").includes(item.kind) && latest.current()), [key]);
}

const EVERY_MS = 20_000;

/**
 * In the background while signed in: when the phone is offline, or saves are
 * waiting, try every 20 seconds, when the app comes to the front and when the
 * browser says it is back online. Opened offline, the session is checked with
 * the server first; then waiting saves are sent. On sign-out the saved copies
 * go (saves stay, for the same person's next sign-in on this phone).
 */
export function useOfflineSync() {
  const { state } = useSession();
  const { online } = useConnection();
  const { waiting } = useOutbox();
  const who = state.status === "signed_in" ? state.me.membershipId : null;
  const openedOffline = state.status === "signed_in" && state.offline === true;
  const hasWaiting = waiting.length > 0;

  useEffect(() => {
    void outbox.load();
  }, []);

  useEffect(() => {
    if (state.status !== "signed_out") return;
    void copies.clear();
    void drafts.clear();
  }, [state.status]);

  useEffect(() => {
    if (!who) return;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        if (openedOffline && !(await session.reconnect())) return;
        if (outbox.mine(who).some((i) => i.status === "waiting")) await outbox.flush(who);
        else if (!connection.get().online) await api.health().catch(() => undefined);
      } finally {
        busy = false;
      }
    };
    void tick();
    if (online && !openedOffline && !hasWaiting) return;
    const timer = setInterval(() => void tick(), EVERY_MS);
    const app = AppState.addEventListener("change", (s) => s === "active" && void tick());
    const web = Platform.OS === "web" && typeof window !== "undefined" ? window : null;
    const back = () => void tick();
    web?.addEventListener("online", back);
    return () => {
      clearInterval(timer);
      app.remove();
      web?.removeEventListener("online", back);
    };
  }, [who, openedOffline, online, hasWaiting]);
}

/** Send now, from the waiting list. */
export async function sendNow() {
  const who = owner();
  if (!who) return;
  const s = session.getState();
  if (s.status === "signed_in" && s.offline) await session.reconnect();
  await outbox.flush(who);
}
