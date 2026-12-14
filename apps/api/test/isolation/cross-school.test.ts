import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startApp } from "../app";
import { client, signIn, world, type World } from "../world";
import { ROUTES } from "./routes";

/**
 * Lock 3: sign in as School A's admin (every permission) and ask for School
 * B's records by id. Every answer must be 404: never B's data, never a 403
 * that would confirm the id exists.
 */
let app: INestApplication;
let w: World;
let tokenA: string;
let ids: Record<string, string>;

beforeAll(async () => {
  app = await startApp();
  w = await world();
  tokenA = (await signIn(app, w.people.adminA.email!)).accessToken;
  const deviceB = (await signIn(app, w.people.accountantB.email!)).refreshToken.split(".")[1]!;
  ids = {
    device: deviceB,
    role: w.B.roles.teacher,
    member: w.m.accountantB.id,
    user: w.people.accountantB.id,
  };
});
afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

const schoolRoutes = Object.entries(ROUTES).filter(([, r]) => r.kind === "school") as [string, { kind: "school"; probe: { method: string; path: string; body?: unknown } }][];

describe("lock 3: School A asks for School B's records", () => {
  it("has school routes to probe", () => {
    expect(schoolRoutes.length).toBeGreaterThan(0);
  });

  it.each(schoolRoutes)("%s answers 404 for School B's id", async (_route, rule) => {
    const path = rule.probe.path.replace(/\{(\w+)\}/g, (_, k: string) => {
      if (!ids[k]) throw new Error(`no School B fixture for {${k}}: add it in cross-school.test.ts`);
      return ids[k];
    });
    const api = client(app);
    const method = rule.probe.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";
    const res = await api[method](path).set("authorization", `Bearer ${tokenA}`).send(rule.probe.body ?? {});
    expect(res.status, `${rule.probe.method} ${path} → ${res.status} ${JSON.stringify(res.body)}`).toBe(404);
  });

  it("School B's records are untouched afterwards", async () => {
    const device = await w.db.school(w.B.id, (tx) => tx.refreshToken.findFirst({ where: { id: ids.device } }));
    expect(device?.revokedAt).toBeNull();
    const member = await w.db.school(w.B.id, (tx) => tx.membership.findFirst({ where: { id: ids.member } }));
    expect(member?.status).toBe("active");
  });
});
