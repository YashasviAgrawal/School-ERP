import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./client";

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
