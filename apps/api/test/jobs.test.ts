import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import type { Job } from "bullmq";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DB, type Db } from "../src/db/db.module";
import { JobsService } from "../src/jobs/jobs.service";
import { handlerFor, schoolProcessor } from "../src/jobs/processors";
import { schoolKey } from "../src/jobs/queues";
import { logPlatformVisit } from "../src/platform/access-log";
import { startApp } from "./app";
import { fixtures } from "./schools";

let app: INestApplication;
let db: Db;
let f: Awaited<ReturnType<typeof fixtures>>;

beforeAll(async () => {
  app = await startApp();
  db = app.get(DB);
  f = await fixtures();
});
afterAll(async () => {
  await f?.cleanup();
  await app?.close();
});

const fakeJob = (data: unknown) => ({ data, name: "t" }) as unknown as Job;

describe("worker jobs run in the job's school", () => {
  it("sees only the job's school", async () => {
    for (const s of [f.a, f.b]) {
      await db.school(s, (tx) => tx.auditLog.create({ data: { schoolId: s, actorType: "system", action: "test", entity: "job" } }));
    }
    schoolProcessor<{ schoolId: string }>("reminders", "count-audit", (tx) => tx.auditLog.findMany({ select: { schoolId: true } }));
    const run = handlerFor("reminders", "count-audit")!;
    const rows = (await run(fakeJob({ schoolId: f.a }), { db })) as { schoolId: string }[];
    expect(rows.length).toBe(1);
    expect(rows[0]!.schoolId).toBe(f.a);
    await expect(run(fakeJob({}), { db })).rejects.toThrow(/no schoolId/);
  });

  it("a school queue refuses a job without a school, and keys always carry the school", async () => {
    await expect(app.get(JobsService).add("notify", "x", {})).rejects.toThrow(/must carry a schoolId/);
    expect(schoolKey(f.a, "dues", 2026)).toBe(`school:${f.a}:dues:2026`);
    expect(() => schoolKey("", "x")).toThrow();
  });
});

describe("platform visits into a school", () => {
  it("are written to the school's own access log, which only that school sees", async () => {
    await logPlatformVisit(db, { platformUserId: f.platformUser, schoolId: f.a, reason: "Ticket 42: fee receipt missing", path: "/schools/x/fees", requestId: randomUUID() });
    const inA = await db.school(f.a, (tx) => tx.platformAccessLog.findMany());
    const inB = await db.school(f.b, (tx) => tx.platformAccessLog.findMany());
    expect(inA).toHaveLength(1);
    expect(inA[0]).toMatchObject({ reason: "Ticket 42: fee receipt missing", access: "read" });
    expect(inB).toHaveLength(0);
  });

  it("need a reason", async () => {
    await expect(logPlatformVisit(db, { platformUserId: f.platformUser, schoolId: f.a, reason: "  " })).rejects.toThrow(/reason/);
  });
});
