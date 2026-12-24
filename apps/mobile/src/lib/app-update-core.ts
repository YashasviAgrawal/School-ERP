import { AppConfig, type AppUpdate } from "@erp/contracts";
import type { Kv } from "./offline-core";

export type UpdateState = {
  /** what the school's server last said: update now, may update, or nothing to do */
  update: AppUpdate;
  config: AppConfig | null;
  /** the newest version whose banner the person closed: it stays closed until a newer one comes out */
  dismissed: string | null;
};

const DISMISSED = "update.dismissed";
/** How long a check counts for when the app comes back to the front. */
export const RECHECK_MS = 6 * 3600_000;

/**
 * Keeping the app up to date (the design's /config): asks the server what this
 * app at this version should do, at launch and when the app comes back to the
 * front. Any answer of 426 from another call means "required" at once. Without
 * a connection nothing changes: the app is never blocked for being offline.
 */
export function createAppUpdate(o: { baseUrl: string; headers: Record<string, string>; fetch: typeof fetch; kv: Kv; now?: () => number }) {
  const now = o.now ?? Date.now;
  let state: UpdateState = { update: "none", config: null, dismissed: null };
  let checkedAt = 0;
  let checking: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: Partial<UpdateState>) => {
    state = { ...state, ...next };
    for (const fn of listeners) fn();
  };

  async function checkOnce() {
    try {
      const res = await o.fetch(`${o.baseUrl.replace(/\/$/, "")}/api/v2/public/app-config`, { headers: { Accept: "application/json", ...o.headers } });
      if (!res.ok) return;
      const parsed = AppConfig.safeParse(await res.json());
      if (!parsed.success) return;
      checkedAt = now();
      set({ update: parsed.data.update, config: parsed.data });
    } catch {
      // offline or the server is down: keep what was known
    }
  }

  return {
    getState: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** At launch: read which banner was closed, then ask the server. */
    async start() {
      const dismissed = await o.kv.get(DISMISSED);
      if (dismissed) set({ dismissed });
      await this.check();
    },
    /** Ask the server now (one question at a time). */
    check() {
      checking ??= checkOnce().finally(() => {
        checking = null;
      });
      return checking;
    },
    /** Back in front: ask again if the last answer is old. An app that must update always asks, in case the rule changed. */
    resumed() {
      if (state.update === "required" || now() - checkedAt >= RECHECK_MS) return this.check();
      return Promise.resolve();
    },
    /** A call came back 426: this version no longer works. Ask for the store link and the note too (an answer also lifts it, if the rule was just eased). */
    refused() {
      if (state.update !== "required") set({ update: "required" });
      void this.check();
    },
    /** "Not now" on the banner. */
    async dismiss() {
      const latest = state.config?.latestVersion ?? null;
      if (!latest) return;
      set({ dismissed: latest });
      await o.kv.set(DISMISSED, latest);
    },
  };
}

/** The banner shows for an update the person may take, until they close it for that version. */
export const showsBanner = (s: UpdateState) => s.update === "available" && !!s.config?.latestVersion && s.config.latestVersion !== s.dismissed;
