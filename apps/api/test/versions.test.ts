import type { INestApplication } from "@nestjs/common";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { retirementHeaders, v2Retirement, versionHeaders } from "../src/common/versions";
import { startApp } from "./app";

/**
 * The design's versioning rules: "A deprecated version answers with
 * Deprecation and Sunset headers", and "An old version stays live for at
 * least one full academic session after its successor ships."
 */

vi.hoisted(() => {
  process.env.API_V2_DEPRECATED_AT = "2027-04-01";
  process.env.API_V2_SUNSET = "2028-03-31";
});

const DEPRECATED = `@${Date.UTC(2027, 3, 1) / 1000}`;
const SUNSET = new Date(Date.UTC(2028, 2, 31)).toUTCString();
let app: INestApplication;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await app?.close();
  delete process.env.API_V2_DEPRECATED_AT;
  delete process.env.API_V2_SUNSET;
});

describe("a version being retired", () => {
  it("answers every call with Deprecation and Sunset, errors included", async () => {
    const ok = await request(app.getHttpServer()).get("/api/v2/health").expect(200);
    expect(ok.headers.deprecation).toBe(DEPRECATED);
    expect(ok.headers.sunset).toBe(SUNSET);
    expect(SUNSET).toBe("Fri, 31 Mar 2028 00:00:00 GMT");
    const refused = await request(app.getHttpServer()).get("/api/v2/students").expect(401);
    expect(refused.headers).toMatchObject({ deprecation: DEPRECATED, sunset: SUNSET });
    const missing = await request(app.getHttpServer()).get("/api/v2/no-such-route").expect(404);
    expect(missing.headers).toMatchObject({ deprecation: DEPRECATED, sunset: SUNSET });
  });

  it("lets the app's web build, on another origin, read them", async () => {
    const res = await request(app.getHttpServer()).get("/api/v2/health").set("Origin", "http://localhost:8081").expect(200);
    const exposed = String(res.headers["access-control-expose-headers"])
      .split(",")
      .map((h) => h.trim().toLowerCase());
    expect(exposed).toEqual(expect.arrayContaining(["deprecation", "sunset", "idempotent-replayed", "x-request-id"]));
  });

  it("sends nothing while the version is current", () => {
    expect(v2Retirement({ API_V2_DEPRECATED_AT: undefined, API_V2_SUNSET: undefined })).toBeNull();
    const res = { set: vi.fn() };
    const next = vi.fn();
    versionHeaders(null)({ originalUrl: "/api/v2/health" } as never, res as never, next);
    expect(res.set).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
    // deprecated with no end day yet: Deprecation alone
    expect(retirementHeaders({ deprecatedAt: new Date(Date.UTC(2027, 3, 1)), sunset: null })).toEqual({ Deprecation: DEPRECATED });
  });
});

describe("the retirement settings", () => {
  // a fresh copy of the settings module, read with these variables
  const ENV = join(__dirname, "../src/config/env.ts");
  async function start(vars: Record<string, string | undefined>) {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    vi.resetModules();
    for (const [k, v] of Object.entries(vars))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    try {
      const mod = (await import(/* @vite-ignore */ ENV)) as { env: () => { API_V2_SUNSET?: string } };
      return mod.env();
    } finally {
      for (const [k, v] of Object.entries(saved))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
  }

  it("keep an old version live for at least a year after its successor ships", async () => {
    await expect(start({ API_V2_DEPRECATED_AT: "2027-04-01", API_V2_SUNSET: "2027-12-31" })).rejects.toThrow(/at least a year/);
    await expect(start({ API_V2_DEPRECATED_AT: undefined, API_V2_SUNSET: "2028-03-31" })).rejects.toThrow(/set API_V2_DEPRECATED_AT too/);
    await expect(start({ API_V2_DEPRECATED_AT: "2027-04-01", API_V2_SUNSET: "31/03/2028" })).rejects.toThrow(/API_V2_SUNSET/);
    expect((await start({ API_V2_DEPRECATED_AT: "2027-04-01", API_V2_SUNSET: "2028-04-01" })).API_V2_SUNSET).toBe("2028-04-01");
    expect((await start({ API_V2_DEPRECATED_AT: "", API_V2_SUNSET: "" })).API_V2_SUNSET).toBeUndefined();
  });
});
