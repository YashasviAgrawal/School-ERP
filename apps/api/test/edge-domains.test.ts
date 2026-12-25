import type { INestApplication } from "@nestjs/common";
import { Client } from "pg";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startApp } from "./app";
import { fixtures, ownerUrl } from "./schools";

const TOKEN = vi.hoisted(() => {
  const t = "edge-test-token-0123456789abcdef0123456789";
  process.env.EDGE_TOKEN = t;
  return t;
});

let app: INestApplication;
let f: Awaited<ReturnType<typeof fixtures>>;
let owner: Client;
const domains = { a: "", b: "" };

beforeAll(async () => {
  f = await fixtures();
  owner = new Client({ connectionString: ownerUrl() });
  await owner.connect();
  domains.a = `admin.${f.a.slice(0, 8)}.example.in`;
  domains.b = `erp.${f.b.slice(0, 8)}.example.in`;
  await owner.query("update schools set custom_domain = $2 where id = $1", [f.a, domains.a]);
  await owner.query("update schools set custom_domain = $2, status = 'archived' where id = $1", [f.b, domains.b]);
  app = await startApp();
});

afterAll(async () => {
  await app?.close();
  await owner?.end();
  await f?.cleanup();
});

const list = () => request(app.getHttpServer()).get("/api/v2/internal/custom-domains");

describe("edge: the schools' own domains, for their certificates", () => {
  it("lists them for the edge server's token, leaving archived schools out", async () => {
    const res = await list().set("X-Edge-Token", TOKEN).expect(200);
    expect(res.body.domains).toContain(domains.a);
    expect(res.body.domains).not.toContain(domains.b);
    expect(res.body.domains.every((d: string) => d === d.toLowerCase())).toBe(true);
  });

  it("answers 404 without the token or with a wrong one", async () => {
    for (const r of [list(), list().set("X-Edge-Token", ""), list().set("X-Edge-Token", `${TOKEN}x`), list().set("X-Edge-Token", "short")]) {
      const res = await r.expect(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
      expect(JSON.stringify(res.body)).not.toContain(domains.a);
    }
  });
});
