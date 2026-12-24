import type { CallHandler, ExecutionContext, INestApplication } from "@nestjs/common";
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { lastValueFrom, of } from "rxjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IdempotencyInterceptor, KEEP_AT_MOST, fingerprint } from "../src/common/idempotency";
import { REDIS } from "../src/common/redis.module";
import { startApp } from "./app";
import { client, signIn, world, type World } from "./world";

/**
 * Submit actions take an idempotency key (the design's conventions): a write
 * sent again with its Idempotency-Key is done once and answered the same, so
 * a retry on a weak network never submits twice.
 */
let app: INestApplication;
let w: World;
let admin: string;
let teacher: string;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const key = () => `test-${randomUUID()}`;
const draft = (title: string, idem?: string, extra: Record<string, string> = {}) =>
  client(app)
    .post("/api/v2/notices")
    .set({ ...auth(admin), ...(idem ? { "idempotency-key": idem } : {}), ...extra })
    .send({ title, body: "Bring a book.", audience: { to: ["parents"] } });
const drafts = (title: string) => w.db.school(w.A.id, (tx) => tx.notice.count({ where: { schoolId: w.A.id, title } }));

beforeAll(async () => {
  app = await startApp();
  w = await world();
  admin = (await signIn(app, w.people.adminA.email!)).accessToken;
  teacher = (await signIn(app, w.people.teacherA.phone!)).accessToken;
});

afterAll(async () => {
  await w?.cleanup();
  await app?.close();
});

describe("a submit sent again with its idempotency key", () => {
  it("is done once, and the retry gets the first answer", async () => {
    const k = key();
    const first = await draft(`Library week ${k}`, k);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.headers["idempotent-replayed"]).toBeUndefined();
    const again = await draft(`Library week ${k}`, k);
    expect(again.status).toBe(201);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body).toEqual(first.body);
    expect(await drafts(`Library week ${k}`)).toBe(1);
  });

  it("is done once when both copies arrive together", async () => {
    const k = key();
    const both = await Promise.all([draft(`Sports day ${k}`, k), draft(`Sports day ${k}`, k)]);
    // one is saved; the other gets its answer, or is told it is still being saved
    expect(both.map((r) => r.status).sort()).toEqual(expect.arrayContaining([201]));
    for (const r of both) expect([201, 409]).toContain(r.status);
    expect(await drafts(`Sports day ${k}`)).toBe(1);
  });

  it("without a key, is done each time as before", async () => {
    const title = `Book fair ${randomUUID()}`;
    expect((await draft(title)).status).toBe(201);
    expect((await draft(title)).status).toBe(201);
    expect(await drafts(title)).toBe(2);
  });

  it("refuses the same key for a different request", async () => {
    const k = key();
    expect((await draft(`Art fair ${k}`, k)).status).toBe(201);
    const other = await draft(`Science fair ${k}`, k);
    expect(other.status).toBe(422);
    expect(other.body.error.message).toBe("This key was already used for a different request. Send it again as a new one.");
    expect(await drafts(`Science fair ${k}`)).toBe(0);
  });

  it("tells a retry that arrives while the first is being saved to wait, in the app's language", async () => {
    const k = key();
    const slot = `erp:idem:s:${w.A.id}:${w.people.adminA.id}:${k}`;
    const redis = app.get<Redis>(REDIS);
    const body = { title: `Quiz ${k}`, body: "Bring a book.", audience: { to: ["parents"] } };
    await redis.set(slot, JSON.stringify({ state: "working", request: fingerprint({ method: "POST", originalUrl: "/api/v2/notices", body }) }), "EX", 60);
    const waiting = await draft(`Quiz ${k}`, k);
    expect(waiting.status).toBe(409);
    expect(waiting.body.error).toMatchObject({
      code: "REQUEST_IN_PROGRESS",
      message: "This is still being saved. Wait a moment, then check before sending it again.",
    });
    const hindi = await draft(`Quiz ${k}`, k, { "accept-language": "hi" });
    expect(hindi.body.error.message).toBe("यह अभी सेव हो रहा है। थोड़ा रुकें, फिर दोबारा भेजने से पहले देख लें।");
    expect(await drafts(`Quiz ${k}`)).toBe(0);
    await redis.del(slot);
  });

  it("doesn't keep a request that failed, so the same key can try again", async () => {
    const k = key();
    const bad = await client(app)
      .post("/api/v2/notices")
      .set({ ...auth(admin), "idempotency-key": k })
      .send({ title: "", body: "x", audience: { to: ["parents"] } });
    expect(bad.status).toBe(422);
    const fixed = await draft(`Fixed ${k}`, k);
    expect(fixed.status).toBe(201);
    expect(fixed.headers["idempotent-replayed"]).toBeUndefined();
  });

  it("belongs to one person: someone else's same key is their own", async () => {
    const k = key();
    expect((await draft(`Mine ${k}`, k)).status).toBe(201);
    const theirs = await client(app)
      .put("/api/v2/notifications/prefs")
      .set({ ...auth(teacher), "idempotency-key": k })
      .send({ muted: ["homework"] });
    expect(theirs.status).toBe(200);
    expect(theirs.headers["idempotent-replayed"]).toBeUndefined();
    expect(theirs.body.muted).toEqual(["homework"]);
  });

  it("must look like a key", async () => {
    const r = await draft("Short key", "x");
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/Idempotency-Key header must be 8 to 200/);
  });
});

describe("the interceptor, with a stand-in store", () => {
  /** a Redis with only what the interceptor uses; `down` makes every call fail */
  const store = (down = false) => {
    const data = new Map<string, string>();
    const fail = () => Promise.reject(new Error("connect ECONNREFUSED"));
    return {
      data,
      redis: {
        set: (k: string, v: string, ...opts: unknown[]) => {
          if (down) return fail();
          if (opts.includes("NX") && data.has(k)) return Promise.resolve(null);
          data.set(k, v);
          return Promise.resolve("OK");
        },
        get: (k: string) => (down ? fail() : Promise.resolve(data.get(k) ?? null)),
        del: (k: string) => (down ? fail() : Promise.resolve(Number(data.delete(k)))),
      } as unknown as Redis,
    };
  };
  const send = async (redis: Redis, answer: unknown, res: { headersSent: boolean } = { headersSent: false }) => {
    const req = {
      method: "POST",
      path: "/api/v2/homework",
      originalUrl: "/api/v2/homework",
      body: { title: "Maths" },
      headers: { "idempotency-key": "k-0123456789abcdef" },
      auth: { kind: "school", schoolId: "school-1", userId: "user-1" },
    };
    const headers: Record<string, string> = {};
    const http = { getRequest: () => req, getResponse: () => ({ ...res, setHeader: (k: string, v: string) => (headers[k] = v) }) };
    const context = { getType: () => "http", switchToHttp: () => http } as unknown as ExecutionContext;
    let ran = 0;
    const next: CallHandler = { handle: () => (ran++, of(answer)) };
    const body = await lastValueFrom(new IdempotencyInterceptor(redis).intercept(context, next));
    return { body, ran, replayed: headers["Idempotent-Replayed"] === "true" };
  };

  it("keeps an ordinary answer and gives it again", async () => {
    const { redis, data } = store();
    expect(await send(redis, { id: "hw-1" })).toEqual({ body: { id: "hw-1" }, ran: 1, replayed: false });
    expect(await send(redis, { id: "hw-2" })).toEqual({ body: { id: "hw-1" }, ran: 0, replayed: true });
    expect([...data.keys()]).toEqual(["erp:idem:s:school-1:user-1:k-0123456789abcdef"]);
  });

  it("saves without the key when the store can't be reached, rather than refusing", async () => {
    const { redis } = store(true);
    expect(await send(redis, { id: "hw-1" })).toEqual({ body: { id: "hw-1" }, ran: 1, replayed: false });
    expect(await send(redis, { id: "hw-2" })).toEqual({ body: { id: "hw-2" }, ran: 1, replayed: false });
  });

  it("doesn't keep an answer over 64 KB, or one the route wrote itself", async () => {
    const big = store();
    const huge = { text: "x".repeat(KEEP_AT_MOST) };
    await send(big.redis, huge);
    expect(big.data.size).toBe(0);
    expect((await send(big.redis, huge)).ran).toBe(1);

    const written = store();
    await send(written.redis, undefined, { headersSent: true });
    expect(written.data.size).toBe(0);
    expect((await send(written.redis, undefined, { headersSent: true })).ran).toBe(1);
  });
});
