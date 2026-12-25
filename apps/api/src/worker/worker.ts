import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Logger as PinoLogger } from "nestjs-pino";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { AppModule } from "../app.module";
import { flushErrorReports, reportJobFailure, startErrorReports } from "../common/error-reports";
import { env } from "../config/env";
import { DB, type Db } from "../db/db.module";
import { JobsService, redisConnection } from "../jobs/jobs.service";
import { handlerFor, registered } from "../jobs/processors";
import { QUEUES } from "../jobs/queues";
import { HEARTBEAT_KEY, registerHeartbeat } from "./heartbeat";

/**
 * The worker: the same modules as the API in a separate process (no HTTP server). It drains
 * every queue; a job's handler is looked up by queue and name.
 */
export async function startWorker() {
  const log = new Logger("Worker");
  startErrorReports("worker");
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(PinoLogger));
  const redis = new Redis(env().REDIS_URL);
  const ctx = { db: app.get<Db>(DB) };
  registerHeartbeat((at) => redis.set(HEARTBEAT_KEY, String(at), "EX", 600));
  const workers = QUEUES.map(
    (q) =>
      new Worker(
        q,
        async (job) => {
          const fn = handlerFor(q, job.name);
          if (!fn) throw new Error(`No handler for ${q}/${job.name}`);
          return fn(job, ctx);
        },
        { connection: redisConnection(), prefix: env().QUEUE_PREFIX, concurrency: q === "pdf" ? 2 : 5 },
      ),
  );
  for (const w of workers) {
    w.on("failed", (job, err) => {
      log.error(`${w.name}/${job?.name} failed (school ${job?.data?.schoolId ?? "-"}): ${err.message}`);
      reportJobFailure(w.name, job, err);
    });
  }
  const platform = app.get(JobsService).queue("platform");
  await platform.upsertJobScheduler("heartbeat", { every: 60_000 }, { name: "heartbeat", data: {} });
  // scheduled notices whose own delayed job was lost still go out, a minute late
  await platform.upsertJobScheduler("send-due-notices", { every: 60_000 }, { name: "send-due-notices", data: {} });
  // parents hear of an absence once it has stood for a few minutes
  await platform.upsertJobScheduler("attendance-alerts", { every: 60_000 }, { name: "attendance-alerts", data: {} });
  // diary posts waiting for a school's digest time go out, one message per family and child
  await platform.upsertJobScheduler("diary-digest", { every: 60_000 }, { name: "diary-digest", data: {} });
  // parents' requests still open past the school's limit remind whoever handles them (once)
  await platform.upsertJobScheduler("request-reminders", { every: 15 * 60_000 }, { name: "request-reminders", data: {} });
  // finished school exports are deleted after their keep date (03:17 India time)
  await platform.upsertJobScheduler("expire-exports", { pattern: "17 3 * * *", tz: "Asia/Kolkata" }, { name: "expire-exports", data: {} });
  // families' data copies are deleted after their keep date (03:23 India time)
  await platform.upsertJobScheduler("expire-data-copies", { pattern: "23 3 * * *", tz: "Asia/Kolkata" }, { name: "expire-data-copies", data: {} });
  // online payments whose confirmation never arrived are checked with the gateway; stale ones close
  await platform.upsertJobScheduler("fee-orders-reconcile", { every: 5 * 60_000 }, { name: "fee-orders-reconcile", data: {} });
  // fee reminders before a due date and while overdue, once a day (10:13 India time)
  await platform.upsertJobScheduler("fee-reminders", { pattern: "13 10 * * *", tz: "Asia/Kolkata" }, { name: "fee-reminders", data: {} });
  // parents of children who left lose their read-only access once the school's window has passed (hourly)
  await platform.upsertJobScheduler("leaver-access", { every: 60 * 60_000 }, { name: "leaver-access", data: {} });
  log.log(`Worker running: ${registered().length} job types on ${QUEUES.length} queues`);
  const stop = async () => {
    await Promise.all(workers.map((w) => w.close()));
    await flushErrorReports();
    await redis.quit();
    await app.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
