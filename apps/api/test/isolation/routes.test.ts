import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRoutes, startApp } from "../app";
import { ROUTES } from "./routes";

let app: INestApplication;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app?.close());

describe("lock 3: every route is in the cross-school registry", () => {
  it("finds the app's routes", () => {
    expect(listRoutes(app)).toContain("GET /api/v2/health");
  });

  it("has no route missing from test/isolation/routes.ts", () => {
    const missing = listRoutes(app).filter((r) => !ROUTES[r]);
    expect(missing, "add each new route to test/isolation/routes.ts with how it keeps schools apart").toEqual([]);
  });

  it("lists no route that no longer exists", () => {
    const live = new Set(listRoutes(app));
    expect(Object.keys(ROUTES).filter((r) => !live.has(r))).toEqual([]);
  });

  it("gives every school route a probe for the School A / School B check", () => {
    const noProbe = Object.entries(ROUTES).filter(([, r]) => r.kind === "school" && !r.probe?.path);
    expect(noProbe.map(([k]) => k)).toEqual([]);
  });
});
