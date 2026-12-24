import { describe, expect, it } from "vitest";
import type { AppConfig } from "@erp/contracts";
import { RECHECK_MS, createAppUpdate, showsBanner } from "../src/lib/app-update-core";
import type { Kv } from "../src/lib/offline-core";

const memoryKv = (): Kv & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void (v === null ? data.delete(k) : data.set(k, v)),
  };
};

const config = (c: Partial<AppConfig>): AppConfig => ({ update: "none", minSupportedVersion: null, latestVersion: null, storeUrl: null, note: null, ...c });

function fakeServer() {
  let answer: AppConfig | "offline" | 500 = config({});
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string> });
    if (answer === "offline") throw new TypeError("Network request failed");
    if (answer === 500) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { fetch, calls, answer: (a: typeof answer) => (answer = a) };
}

const HEADERS = { "x-client": "mobile", "x-app-brand": "common", "x-app-platform": "android", "x-app-version": "1.0.0" };

describe("keeping the app up to date", () => {
  it("asks the server at launch, sending which app and version this is", async () => {
    const server = fakeServer();
    server.answer(config({ update: "available", latestVersion: "1.2.0", storeUrl: "https://play.google.com/x" }));
    const u = createAppUpdate({ baseUrl: "http://api.test/", headers: HEADERS, fetch: server.fetch, kv: memoryKv() });
    await u.start();
    expect(server.calls[0].url).toBe("http://api.test/api/v2/public/app-config");
    expect(server.calls[0].headers).toMatchObject(HEADERS);
    expect(u.getState().update).toBe("available");
    expect(showsBanner(u.getState())).toBe(true);
  });

  it("never blocks the app for being offline or for a server error", async () => {
    const server = fakeServer();
    server.answer("offline");
    const u = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv: memoryKv() });
    await u.start();
    expect(u.getState().update).toBe("none");
    server.answer(500);
    await u.check();
    expect(u.getState().update).toBe("none");
  });

  it("closes the banner for that version only, and remembers it across launches", async () => {
    const server = fakeServer();
    const kv = memoryKv();
    server.answer(config({ update: "available", latestVersion: "1.2.0" }));
    const u = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv });
    await u.start();
    await u.dismiss();
    expect(showsBanner(u.getState())).toBe(false);

    const again = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv });
    await again.start();
    expect(showsBanner(again.getState())).toBe(false);

    server.answer(config({ update: "available", latestVersion: "1.3.0" }));
    await again.check();
    expect(showsBanner(again.getState())).toBe(true);
  });

  it("asks again back in front only once the last answer is old, but always while an update is required", async () => {
    let now = 1_000_000;
    const server = fakeServer();
    const u = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv: memoryKv(), now: () => now });
    await u.start();
    await u.resumed();
    expect(server.calls).toHaveLength(1);
    now += RECHECK_MS;
    await u.resumed();
    expect(server.calls).toHaveLength(2);

    server.answer(config({ update: "required", minSupportedVersion: "1.1.0" }));
    await u.check();
    await u.resumed();
    expect(server.calls).toHaveLength(4);
  });

  it("turns to required on a 426 at once, even offline, and an answer from the server lifts it if the rule was eased", async () => {
    const server = fakeServer();
    const u = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv: memoryKv() });
    await u.start();
    server.answer("offline");
    u.refused();
    expect(u.getState().update).toBe("required");
    await u.check();
    expect(u.getState().update).toBe("required");

    server.answer(config({ update: "required", minSupportedVersion: "1.1.0", storeUrl: "https://play.google.com/x", note: "Needed for the new fees" }));
    await u.check();
    expect(u.getState().config).toMatchObject({ storeUrl: "https://play.google.com/x", note: "Needed for the new fees" });

    server.answer(config({}));
    await u.check();
    expect(u.getState().update).toBe("none");
  });

  it("shares one question when several ask at once", async () => {
    const server = fakeServer();
    const u = createAppUpdate({ baseUrl: "http://api.test", headers: HEADERS, fetch: server.fetch, kv: memoryKv() });
    await Promise.all([u.check(), u.check(), u.check()]);
    expect(server.calls).toHaveLength(1);
  });
});
