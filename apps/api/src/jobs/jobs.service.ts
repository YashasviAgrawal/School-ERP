import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { type JobsOptions, Queue } from "bullmq";
import { env } from "../config/env";
import { needsSchool, type QueueName } from "./queues";

function connection() {
  const u = new URL(env().REDIS_URL);
  return { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0, maxRetriesPerRequest: null };
}

/** Adds jobs for the worker. Refuses a school queue job without a school id. */
@Injectable()
export class JobsService implements OnApplicationShutdown {
  private readonly queues = new Map<QueueName, Queue>();

  queue(name: QueueName) {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: connection(), prefix: env().QUEUE_PREFIX });
      this.queues.set(name, q);
    }
    return q;
  }

  async add<T extends { schoolId?: string | null }>(queue: QueueName, name: string, data: T, opts: JobsOptions = {}) {
    if (needsSchool(queue) && !data.schoolId) throw new Error(`Job ${queue}/${name} must carry a schoolId.`);
    return this.queue(queue).add(name, data, { removeOnComplete: 1000, removeOnFail: 5000, attempts: 3, backoff: { type: "exponential", delay: 5000 }, ...opts });
  }

  async onApplicationShutdown() {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
  }
}

export { connection as redisConnection };
