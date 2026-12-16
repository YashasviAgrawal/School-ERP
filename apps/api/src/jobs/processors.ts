import type { Job } from "bullmq";
import type { Db, Tx } from "../db/db.module";
import type { QueueName, SchoolJob } from "./queues";

/** What a job handler gets from the worker besides the job. */
export type JobContext = { db: Db };
type Handler = (job: Job, ctx: JobContext) => Promise<unknown>;

/**
 * Feature modules register what each job does; the worker process runs them. The API
 * process only adds jobs, so registering here costs nothing there.
 */
const handlers = new Map<string, Handler>();

/** A platform job (no school): heartbeat, cross-school housekeeping. */
export function processor(queue: QueueName, name: string, fn: Handler) {
  handlers.set(`${queue}:${name}`, fn);
}

/**
 * A job for one school. It runs inside db.school(job.data.schoolId), the same
 * school transaction a request gets, so row-level security applies to the
 * worker exactly as to the API. A job without a school id fails.
 */
export function schoolProcessor<D extends SchoolJob>(queue: Exclude<QueueName, "platform">, name: string, fn: (tx: Tx, data: D, job: Job) => Promise<unknown>) {
  processor(queue, name, async (job, ctx) => {
    const data = job.data as D;
    if (!data?.schoolId) throw new Error(`${queue}/${name}: the job has no schoolId`);
    return ctx.db.school(data.schoolId, (tx) => fn(tx, data, job));
  });
}

export function handlerFor(queue: QueueName, name: string) {
  return handlers.get(`${queue}:${name}`);
}

export function registered() {
  return [...handlers.keys()];
}
