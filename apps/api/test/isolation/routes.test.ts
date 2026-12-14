import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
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

  it("lets a route that takes an id be a 'school' route (probed) or a signed link, never 'self' or public", () => {
    const wrong = Object.entries(ROUTES).filter(([k, r]) => /\/:\w+/.test(k) && r.kind !== "school" && r.kind !== "signed-link" && r.kind !== "platform");
    expect(wrong.map(([k]) => k)).toEqual([]);
  });

  it("answers 401 without a token on every route that isn't public (so none is open by mistake)", async () => {
    const closed = Object.entries(ROUTES).filter(([, r]) => r.kind === "self" || r.kind === "school" || r.kind === "platform");
    const open: string[] = [];
    for (const [route] of closed) {
      const [method, path] = route.split(" ") as [string, string];
      const url = path.replace(/:\w+/g, "00000000-0000-4000-8000-000000000000");
      const res = await request(app.getHttpServer())[method.toLowerCase() as "get"](url).send({});
      if (res.status !== 401) open.push(`${route} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });
});
