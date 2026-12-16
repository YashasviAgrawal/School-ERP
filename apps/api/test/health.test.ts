import "reflect-metadata";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HealthResponse } from "@erp/contracts";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";

let app: INestApplication;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication({ logger: false }));
  await app.init();
});
afterAll(() => app?.close());

describe("health", () => {
  it("answers under /api/v2 with each dependency's state and a request id", async () => {
    const res = await request(app.getHttpServer()).get("/api/v2/health").expect(200);
    const body = HealthResponse.parse(res.body);
    expect(body.status).toBe("ok");
    expect(body.checks.db.ok).toBe(true);
    expect(body.checks.redis.ok).toBe(true);
    expect(res.headers["x-request-id"]).toMatch(/^[\w-]{8,}$/);
  });

  it("answers an unknown route in the one error shape", async () => {
    const res = await request(app.getHttpServer()).get("/api/v2/nowhere").expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("sends security headers", async () => {
    const res = await request(app.getHttpServer()).get("/api/v2/health").expect(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
