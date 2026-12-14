import type { Job } from "bullmq";
import type { QueueName } from "./queues";

type Handler = (job: Job) => Promise<unknown>;

/**
 * Feature modules register what each job does; the worker process runs them. The API
 * process only adds jobs, so registering here costs nothing there.
 */
const handlers = new Map<string, Handler>();

export function processor(queue: QueueName, name: string, fn: Handler) {
  handlers.set(`${queue}:${name}`, fn);
}

export function handlerFor(queue: QueueName, name: string) {
  return handlers.get(`${queue}:${name}`);
}

export function registered() {
  return [...handlers.keys()];
}
