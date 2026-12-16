import { useEffect } from "react";
import { AppState } from "react-native";
import type { MyNoticePage, NotificationPage } from "@erp/contracts";
import { api } from "./api";
import { createStore, useStore } from "./store";

/** Unread notices and alerts, for the tab badges. */
const unread = createStore({ notices: 0, inbox: 0 });

export async function refreshUnread() {
  const [n, i] = await Promise.all([
    api.get<MyNoticePage>("/my/notices", { query: { limit: 1 } }).catch(() => null),
    api.get<NotificationPage>("/notifications", { query: { limit: 1 } }).catch(() => null),
  ]);
  unread.set((u) => ({ notices: n?.unread ?? u.notices, inbox: i?.unread ?? u.inbox }));
}

export function clearUnread() {
  unread.set({ notices: 0, inbox: 0 });
}

/** The counts, checked when the app comes to the front and every minute while it's open. */
export function useUnread(active: boolean) {
  useEffect(() => {
    if (!active) return;
    void refreshUnread();
    const t = setInterval(() => void refreshUnread(), 60_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && void refreshUnread());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [active]);
  return useStore(unread);
}
