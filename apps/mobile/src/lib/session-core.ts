import { ApiError, createApiClient } from "@erp/api-client";
import type { ClientKind, Me, RefreshResult, SignInResult } from "@erp/contracts";

/** Where the refresh token lives between launches (SecureStore on a phone). */
export type TokenStore = { get(): Promise<string | null>; set(token: string | null): Promise<void> };

export type SessionState =
  | { status: "loading" }
  /** "expired": the server ended the session (signed out elsewhere, suspended, too long unused) */
  | { status: "signed_out"; reason?: "expired" }
  /** a saved session that couldn't be checked: no network, or the server is down */
  | { status: "offline" }
  | { status: "signed_in"; me: Me };

export type SessionOptions = {
  baseUrl: string;
  headers?: Record<string, string>;
  /**
   * "body": the app keeps the refresh token itself (SecureStore) and sends it in the body.
   * "cookie": the web build lets the API keep it in an httpOnly cookie, out of reach of scripts.
   */
  transport: "body" | "cookie";
  store: TokenStore;
  /** how this device appears in "Signed-in devices" */
  device?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

/** Errors that mean the saved session is gone for good, not "try again later". */
const isFinal = (e: unknown) => e instanceof ApiError && (e.status === 400 || e.status === 401 || e.status === 403);

/**
 * The app's session, without React: the 15-minute access token in memory, the
 * refresh token in the store, one shared renewal at a time (the refresh token
 * rotates, so two at once would race), and a state the screens subscribe to.
 */
export function createSession(o: SessionOptions) {
  const client: ClientKind = o.transport === "body" ? "app" : "web";
  const headers = { ...o.headers, ...(o.transport === "cookie" ? { "x-erp-client": "web" } : {}) };
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let state: SessionState = { status: "loading" };
  let accessToken: string | null = null;
  let started: Promise<void> | null = null;
  let renewing: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();

  function set(next: SessionState) {
    state = next;
    for (const fn of listeners) fn();
  }

  async function forget(reason?: "expired") {
    accessToken = null;
    await o.store.set(null);
    set(reason ? { status: "signed_out", reason } : { status: "signed_out" });
  }

  /** For the refresh and sign-out calls themselves: no refresh hook. */
  const bare = createApiClient({ baseUrl: o.baseUrl, headers, fetch: o.fetch });

  async function renewOnce(): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const saved = o.transport === "body" ? await o.store.get() : null;
      if (o.transport === "body" && !saved) {
        await forget(state.status === "signed_in" ? "expired" : undefined);
        return false;
      }
      try {
        const r = await bare.post<RefreshResult>("/auth/refresh", saved ? { refreshToken: saved } : {});
        if (r.tokens.refreshToken) await o.store.set(r.tokens.refreshToken);
        accessToken = r.tokens.accessToken;
        set({ status: "signed_in", me: r.me });
        return true;
      } catch (e) {
        // another renewal with the same token is a moment ahead: wait for it to land, then use the new token
        if (e instanceof ApiError && e.code === "REFRESH_RACE") {
          await sleep(300 + attempt * 300);
          continue;
        }
        if (isFinal(e)) {
          await forget(state.status === "signed_in" ? "expired" : undefined);
          return false;
        }
        throw e;
      }
    }
    return false;
  }

  /** Get a new access token. Resolves false when the person must sign in again; throws when offline. */
  function renew(): Promise<boolean> {
    renewing ??= renewOnce().finally(() => {
      renewing = null;
    });
    return renewing;
  }

  const api = createApiClient({
    baseUrl: o.baseUrl,
    headers,
    fetch: o.fetch,
    getAccessToken: () => accessToken,
    refresh: () => renew().catch(() => false),
  });

  return {
    api,
    client,
    device: o.device,
    getState: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },

    /** On launch: pick up the saved session, if there is one. Safe to call more than once. */
    start() {
      started ??= (async () => {
        if (o.transport === "body" && !(await o.store.get())) return set({ status: "signed_out" });
        try {
          await renew();
        } catch {
          set({ status: "offline" });
        }
      })();
      return started;
    },

    /** The person changed on the server (the privacy notice accepted, say): show the fresh details. */
    setMe(me: Me) {
      if (state.status === "signed_in") set({ status: "signed_in", me });
    },

    /** Try again after "offline". */
    async retry() {
      set({ status: "loading" });
      try {
        await renew();
      } catch {
        set({ status: "offline" });
      }
    },

    /** A sign-in step answered "signed_in": keep the tokens. */
    async signedIn(result: SignInResult) {
      if (result.status !== "signed_in") throw new Error("Not signed in yet: choose a school first.");
      if (result.tokens.refreshToken) await o.store.set(result.tokens.refreshToken);
      accessToken = result.tokens.accessToken;
      set({ status: "signed_in", me: result.me });
      return result.me;
    },

    /** Move to another school or role (a new session; the old one ends on the server). */
    async switchTo(membershipId: string) {
      const r = await api.post<SignInResult>("/auth/switch", { membershipId, surface: "app", client, device: o.device });
      // the server ended the old token family; until the new tokens are saved, nothing else may renew
      return this.signedIn(r);
    },

    /** Sign out on this device. The local session ends even if the server can't be reached. */
    async signOut() {
      const saved = o.transport === "body" ? await o.store.get() : null;
      try {
        await bare.post("/auth/sign-out", saved ? { refreshToken: saved } : {});
      } catch {
        // offline: the token will expire on its own; the device forgets it now
      }
      await forget();
    },

    /** Signed out everywhere from this device: end every session on the server, then here. */
    async signOutEverywhere() {
      await api.post("/auth/sign-out-everywhere");
      await forget();
    },
  };
}

export type Session = ReturnType<typeof createSession>;
