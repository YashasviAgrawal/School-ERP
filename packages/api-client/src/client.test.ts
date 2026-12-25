import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, retiringFrom } from "./client";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("api client", () => {
  it("prefixes /api/v2, adds the token and drops empty query values", async () => {
    const fetch = vi.fn(async () => json(200, { ok: true }));
    const api = createApiClient({ baseUrl: "http://api.test/", getAccessToken: () => "tok", fetch });
    await api.get("/students", { query: { q: "riya", page: 2, empty: "", none: undefined } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.test/api/v2/students?q=riya&page=2");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("turns the API's error shape into an ApiError", async () => {
    const api = createApiClient({
      baseUrl: "",
      fetch: async () => json(404, { error: { code: "NOT_FOUND", message: "No such student.", requestId: "req-12345678" } }),
    });
    const err = await api.get("/students/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: "NOT_FOUND", message: "No such student.", requestId: "req-12345678" });
  });

  it("refreshes once on 401 and retries, sharing one refresh between parallel calls", async () => {
    let token = "old";
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      (init?.headers as Record<string, string>).Authorization === "Bearer new" ? json(200, { ok: 1 }) : json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in" } }),
    );
    const refresh = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      token = "new";
      return true;
    });
    const api = createApiClient({ baseUrl: "", getAccessToken: () => token, refresh, fetch });
    const [a, b] = await Promise.all([api.get("/a"), api.get("/b")]);
    expect(a).toEqual({ ok: 1 });
    expect(b).toEqual({ ok: 1 });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("uses a token renewed while the call was on its way, without renewing again", async () => {
    let token: string | null = null;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>).Authorization;
      // the renewal lands while the first call is on its way (an app opened offline, coming back online)
      if (!auth) token = "new";
      return auth === "Bearer new" ? json(200, { ok: 1 }) : json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in" } });
    });
    const refresh = vi.fn(async () => true);
    const api = createApiClient({ baseUrl: "", getAccessToken: () => token, refresh, fetch });
    expect(await api.get("/a")).toEqual({ ok: 1 });
    expect(refresh).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("signs out when the refresh fails", async () => {
    const onSignedOut = vi.fn();
    const api = createApiClient({
      baseUrl: "",
      refresh: async () => false,
      onSignedOut,
      fetch: async () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in" } }),
    });
    await expect(api.get("/a")).rejects.toMatchObject({ status: 401 });
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  it("doesn't refresh on a wrong password, but does for the signed-in /auth routes", async () => {
    const refresh = vi.fn(async () => false);
    const fetch = async () => json(401, { error: { code: "WRONG_PASSWORD", message: "No match" } });
    const api = createApiClient({ baseUrl: "", refresh, fetch });
    await expect(api.post("/auth/password", { identifier: "a", password: "b" })).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    await expect(api.post("/platform/auth/sign-in", {})).rejects.toMatchObject({ status: 401 });
    expect(refresh).not.toHaveBeenCalled();
    await expect(api.get("/auth/me")).rejects.toMatchObject({ status: 401 });
    await expect(api.put("/auth/password", { next: "x" })).rejects.toMatchObject({ status: 401 });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("reports a network failure in plain words", async () => {
    const api = createApiClient({
      baseUrl: "",
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    const err = (await api.get("/a").catch((e: unknown) => e)) as ApiError;
    expect(err.isNetwork).toBe(true);
    expect(err.message).toMatch(/internet connection/);
  });

  it("checks answers against a schema", async () => {
    const api = createApiClient({ baseUrl: "", fetch: async () => json(200, { status: "ok", version: "1", checks: {} }) });
    await expect(api.health()).resolves.toMatchObject({ status: "ok" });
  });
});

describe("writes saved once (Idempotency-Key)", () => {
  const keyOf = (fetch: ReturnType<typeof vi.fn>, call: number) =>
    ((fetch.mock.calls[call] as unknown as [string, RequestInit])[1].headers as Record<string, string>)["Idempotency-Key"];
  const offline = () => Promise.reject(new TypeError("Network request failed"));

  it("sends the same key when an unanswered write is sent again, and a new one after an answer", async () => {
    let up = false;
    const fetch = vi.fn(async () => (up ? json(201, { id: "r1" }) : offline()));
    const api = createApiClient({ baseUrl: "", fetch, idempotentWrites: true });
    await expect(api.post("/my/requests", { kind: "leave" })).rejects.toMatchObject({ code: "NETWORK" });
    up = true;
    await api.post("/my/requests", { kind: "leave" });
    expect(keyOf(fetch, 0)).toMatch(/^k-[0-9a-f]{32}$/);
    expect(keyOf(fetch, 1)).toBe(keyOf(fetch, 0));
    // answered: the same write again is a new one
    await api.post("/my/requests", { kind: "leave" });
    expect(keyOf(fetch, 2)).not.toBe(keyOf(fetch, 1));
  });

  it("keeps the key while the first is still being saved, and drops it after a refusal", async () => {
    const answers = [
      json(409, { error: { code: "REQUEST_IN_PROGRESS", message: "This is still being saved." } }),
      json(422, { error: { code: "VALIDATION_FAILED", message: "Choose a date." } }),
      json(200, {}),
    ];
    const fetch = vi.fn(async () => answers.shift()!);
    const api = createApiClient({ baseUrl: "", fetch, idempotentWrites: true });
    await api.put("/attendance/registers/s1/2026-07-01", { marks: [] }).catch(() => undefined);
    await api.put("/attendance/registers/s1/2026-07-01", { marks: [] }).catch(() => undefined);
    await api.put("/attendance/registers/s1/2026-07-01", { marks: [] });
    expect(keyOf(fetch, 1)).toBe(keyOf(fetch, 0));
    expect(keyOf(fetch, 2)).not.toBe(keyOf(fetch, 1));
  });

  it("gives a different write its own key, and keeps the key through a token refresh", async () => {
    let token = "old";
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      (init?.headers as Record<string, string>).Authorization === "Bearer new" ? json(200, {}) : json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in" } }),
    );
    const api = createApiClient({ baseUrl: "", fetch, idempotentWrites: true, getAccessToken: () => token, refresh: async () => ((token = "new"), true) });
    await api.post("/homework", { title: "Maths" });
    expect(keyOf(fetch, 1)).toBe(keyOf(fetch, 0));
    await api.post("/homework", { title: "Science" });
    expect(keyOf(fetch, 2)).not.toBe(keyOf(fetch, 1));
  });

  it("uses the caller's key, and the unanswered write's key through keyFor", async () => {
    const fetch = vi.fn(offline);
    const api = createApiClient({ baseUrl: "", fetch, idempotentWrites: true });
    await api.put("/marks/sheets/m1", { rows: [1] }).catch(() => undefined);
    // an outbox keeps the key the screen's own attempt used
    expect(api.keyFor("PUT", "/marks/sheets/m1", { rows: [1] })).toBe(keyOf(fetch, 0));
    await api.put("/marks/sheets/m1", { rows: [1] }, { idempotencyKey: "k-kept-by-the-outbox" }).catch(() => undefined);
    expect(keyOf(fetch, 1)).toBe("k-kept-by-the-outbox");
  });

  it("leaves reads, sign-in, uploads and clients that don't ask without a key", async () => {
    const fetch = vi.fn(async () => json(200, {}));
    const api = createApiClient({ baseUrl: "", fetch, idempotentWrites: true });
    await api.get("/my/requests");
    await api.post("/auth/otp/request", { phone: "+919810000006" });
    await api.post("/auth/switch", { membershipId: "m1" });
    await api.post("/uploads/u1", new FormData());
    await createApiClient({ baseUrl: "", fetch }).post("/homework", { title: "Maths" });
    for (let i = 0; i < 5; i++) expect(keyOf(fetch, i)).toBeUndefined();
  });
});

describe("a version being retired (Deprecation and Sunset)", () => {
  const retiring = (status: number, body: unknown, headers: Record<string, string>) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  it("tells the app after each answer that carries them, errors included", async () => {
    const seen: unknown[] = [];
    const headers = { Deprecation: "@1806537600", Sunset: "Fri, 31 Mar 2028 00:00:00 GMT" };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(retiring(200, { ok: true }, headers))
      .mockResolvedValueOnce(retiring(404, { error: { code: "NOT_FOUND", message: "No such student." } }, headers))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const api = createApiClient({ baseUrl: "", fetch, onRetiring: (r) => seen.push(r) });
    await api.get("/health");
    await api.get("/students/x").catch(() => undefined);
    await api.get("/health");
    const expected = { deprecatedAt: "2027-04-01T00:00:00.000Z", sunset: "2028-03-31T00:00:00.000Z" };
    expect(seen).toEqual([expected, expected]);
  });

  it("reads the headers' forms, and nothing from a current version", () => {
    const h = (o: Record<string, string>) => new Headers(o);
    expect(retiringFrom(h({}))).toBeNull();
    expect(retiringFrom(h({ Sunset: "Fri, 31 Mar 2028 00:00:00 GMT" }))).toBeNull();
    expect(retiringFrom(h({ Deprecation: "@1806537600" }))).toEqual({ deprecatedAt: "2027-04-01T00:00:00.000Z", sunset: null });
    expect(retiringFrom(h({ Deprecation: "true", Sunset: "not a date" }))).toEqual({ deprecatedAt: null, sunset: null });
  });
});
