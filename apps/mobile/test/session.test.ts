import { describe, expect, it, vi } from "vitest";
import { createSession, type TokenStore } from "../src/lib/session-core";

const me = (name = "Sunita Verma") => ({
  user: { id: "00000000-0000-4000-8000-000000000001", name, email: null, phone: "+919810000004", hasPassword: false, mustChangePassword: false },
  school: { id: "00000000-0000-4000-8000-0000000000a1", name: "St. Anthony's", code: "STANTHONY", slug: "stanthony", color: null, logoUrl: null },
  membershipId: "00000000-0000-4000-8000-0000000000b1",
  role: { id: "00000000-0000-4000-8000-0000000000c1", key: "parent", name: "Parent", audience: "parent" as const, color: "#0ea5e9" },
  permissions: {},
  modules: ["attendance"],
  otherMemberships: 0,
  alsoHere: null,
  privacyNeeded: false,
  idleMinutes: 30,
});

function memoryStore(initial: string | null = null) {
  let value = initial;
  const store: TokenStore & { value: () => string | null } = {
    get: async () => value,
    set: async (v) => {
      value = v;
    },
    value: () => value,
  };
  return store;
}

type Call = { path: string; body: unknown; headers: Record<string, string> };
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const err = (status: number, code: string) => json(status, { error: { code, message: code } });

/** A tiny fake API: each handler answers one path. */
function fakeApi(handlers: Record<string, (c: Call, n: number) => Response | Promise<Response>>) {
  const calls: Call[] = [];
  const counts: Record<string, number> = {};
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).replace("http://api.test/api/v2", "").split("?")[0];
    const call: Call = { path, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: (init?.headers ?? {}) as Record<string, string> };
    calls.push(call);
    counts[path] = (counts[path] ?? 0) + 1;
    const h = handlers[path];
    if (!h) return err(404, "NOT_FOUND");
    return h(call, counts[path]);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

const tokens = (n: number) => ({
  accessToken: `access-${n}`,
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshToken: `school.row.refresh-${n}`,
});

const make = (store: TokenStore, fetch: typeof globalThis.fetch, transport: "body" | "cookie" = "body") =>
  createSession({ baseUrl: "http://api.test", transport, store, fetch, device: "Test phone", sleep: async () => {} });

describe("app session", () => {
  it("starts signed out without a saved token, and asks the server nothing", async () => {
    const { fetch, calls } = fakeApi({});
    const s = make(memoryStore(), fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "signed_out" });
    expect(calls).toHaveLength(0);
  });

  it("picks up a saved session on launch and saves the rotated refresh token", async () => {
    const store = memoryStore("school.row.refresh-0");
    const { fetch, calls } = fakeApi({ "/auth/refresh": () => json(200, { tokens: tokens(1), me: me() }) });
    const s = make(store, fetch);
    await Promise.all([s.start(), s.start()]);
    expect(s.getState()).toMatchObject({ status: "signed_in", me: { user: { name: "Sunita Verma" } } });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ refreshToken: "school.row.refresh-0" });
    expect(store.value()).toBe("school.row.refresh-1");
  });

  it("forgets a session the server ended", async () => {
    const store = memoryStore("school.row.refresh-0");
    const { fetch } = fakeApi({ "/auth/refresh": () => err(401, "UNAUTHENTICATED") });
    const s = make(store, fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "signed_out" });
    expect(store.value()).toBeNull();
  });

  it("keeps the saved session when offline or the server fails, and can try again", async () => {
    const store = memoryStore("school.row.refresh-0");
    let up = false;
    const { fetch } = fakeApi({
      "/auth/refresh": () => {
        if (!up) throw new TypeError("Network request failed");
        return json(200, { tokens: tokens(1), me: me() });
      },
    });
    const s = make(store, fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "offline" });
    expect(store.value()).toBe("school.row.refresh-0");

    const down = make(store, fakeApi({ "/auth/refresh": () => err(503, "UNAVAILABLE") }).fetch);
    await down.start();
    expect(down.getState()).toEqual({ status: "offline" });
    expect(store.value()).toBe("school.row.refresh-0");

    up = true;
    await s.retry();
    expect(s.getState().status).toBe("signed_in");
  });

  it("renews once for many calls that hit an expired access token, then retries them", async () => {
    const store = memoryStore();
    const { fetch, calls } = fakeApi({
      "/auth/refresh": () => json(200, { tokens: tokens(2), me: me() }),
      "/auth/me": (c) => (c.headers.Authorization === "Bearer access-2" ? json(200, me("Renewed")) : err(401, "UNAUTHENTICATED")),
    });
    const s = make(store, fetch);
    await s.signedIn({ status: "signed_in", tokens: tokens(1), me: me() });
    expect(store.value()).toBe("school.row.refresh-1");

    const answers = await Promise.all([
      s.api.get<{ user: { name: string } }>("/auth/me"),
      s.api.get<{ user: { name: string } }>("/auth/me"),
      s.api.get<{ user: { name: string } }>("/auth/me"),
    ]);
    expect(answers.map((a) => a.user.name)).toEqual(["Renewed", "Renewed", "Renewed"]);
    expect(calls.filter((c) => c.path === "/auth/refresh")).toHaveLength(1);
    expect(store.value()).toBe("school.row.refresh-2");
  });

  it("says the session expired when a renewal is refused while signed in", async () => {
    const store = memoryStore();
    const { fetch } = fakeApi({ "/auth/refresh": () => err(401, "UNAUTHENTICATED"), "/auth/me": () => err(401, "UNAUTHENTICATED") });
    const s = make(store, fetch);
    await s.signedIn({ status: "signed_in", tokens: tokens(1), me: me() });
    await expect(s.api.get("/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(s.getState()).toEqual({ status: "signed_out", reason: "expired" });
    expect(store.value()).toBeNull();
  });

  it("waits and retries when another renewal with the same token is a moment ahead", async () => {
    const store = memoryStore("school.row.refresh-0");
    const { fetch, calls } = fakeApi({
      "/auth/refresh": (_c, n) => {
        if (n === 1) {
          void store.set("school.row.refresh-1"); // the other renewal landed meanwhile
          return err(409, "REFRESH_RACE");
        }
        return json(200, { tokens: tokens(2), me: me() });
      },
    });
    const s = make(store, fetch);
    await s.start();
    expect(s.getState().status).toBe("signed_in");
    expect(calls.map((c) => (c.body as { refreshToken: string }).refreshToken)).toEqual(["school.row.refresh-0", "school.row.refresh-1"]);
  });

  it("asks to sign in again when the renewed token never arrives, rather than waiting for ever", async () => {
    const store = memoryStore("school.row.refresh-0");
    const { fetch, calls } = fakeApi({ "/auth/refresh": () => err(409, "REFRESH_RACE") });
    const s = make(store, fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "signed_out" });
    expect(store.value()).toBeNull();
    expect(calls).toHaveLength(6);
  });

  it("signs out with the saved token and forgets it even when offline", async () => {
    const store = memoryStore();
    const { fetch, calls } = fakeApi({ "/auth/sign-out": () => json(204) });
    const s = make(store, fetch);
    await s.signedIn({ status: "signed_in", tokens: tokens(1), me: me() });
    await s.signOut();
    expect(calls[0]).toMatchObject({ path: "/auth/sign-out", body: { refreshToken: "school.row.refresh-1" } });
    expect(s.getState()).toEqual({ status: "signed_out" });
    expect(store.value()).toBeNull();

    const offline = make(memoryStore("school.row.refresh-5"), fakeApi({ "/auth/sign-out": () => Promise.reject(new TypeError("offline")) }).fetch);
    await offline.signOut();
    expect(offline.getState()).toEqual({ status: "signed_out" });
  });

  it("switches school with a new session", async () => {
    const store = memoryStore();
    const { fetch, calls } = fakeApi({ "/auth/switch": () => json(200, { status: "signed_in", tokens: tokens(9), me: me("At the other school") }) });
    const s = make(store, fetch);
    await s.signedIn({ status: "signed_in", tokens: tokens(1), me: me() });
    await s.switchTo("00000000-0000-4000-8000-0000000000b2");
    expect(calls[0].body).toEqual({ membershipId: "00000000-0000-4000-8000-0000000000b2", surface: "app", client: "app", device: "Test phone" });
    expect(calls[0].headers.Authorization).toBe("Bearer access-1");
    expect(store.value()).toBe("school.row.refresh-9");
    expect(s.getState()).toMatchObject({ status: "signed_in", me: { user: { name: "At the other school" } } });
  });

  it("takes fresh details from the server, and only while signed in", async () => {
    const store = memoryStore();
    const { fetch } = fakeApi({});
    const s = make(store, fetch);
    s.setMe(me("Too early"));
    expect(s.getState().status).toBe("loading");
    await s.signedIn({ status: "signed_in", tokens: tokens(1), me: { ...me(), privacyNeeded: true } });
    let told = 0;
    s.subscribe(() => told++);
    s.setMe(me("After the notice"));
    expect(told).toBe(1);
    expect(s.getState()).toMatchObject({ status: "signed_in", me: { privacyNeeded: false, user: { name: "After the notice" } } });
  });

  it("on the web build, leaves the refresh token to the httpOnly cookie", async () => {
    const store = memoryStore();
    const { fetch, calls } = fakeApi({ "/auth/refresh": () => json(200, { tokens: { ...tokens(1), refreshToken: undefined }, me: me() }) });
    const s = make(store, fetch, "cookie");
    expect(s.client).toBe("web");
    await s.start();
    expect(s.getState().status).toBe("signed_in");
    expect(calls[0].body).toEqual({});
    expect(calls[0].headers["x-erp-client"]).toBe("web");
    expect(store.value()).toBeNull();
  });
});
