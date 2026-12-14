import { processor } from "../jobs/processors";

export const HEARTBEAT_KEY = "erp:worker:heartbeat";

/** Every minute the worker writes the time, so /health can tell whether it is running. */
export function registerHeartbeat(write: (at: number) => Promise<unknown>) {
  processor("platform", "heartbeat", async () => write(Date.now()));
}
