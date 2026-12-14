/**
 * Background worker: drains the event outbox and runs scheduled jobs
 * (daily diary digest, request reminders). Run alongside `next start`.
 */
import "dotenv/config";
import "@/server/bootstrap";
import { drainOutbox } from "@/server/core/events/dispatcher";
import { runScheduledJobs } from "@/server/jobs";

const INTERVAL_MS = 5_000;

async function tick() {
  try {
    const n = await drainOutbox();
    if (n) console.log(`[worker] processed ${n} event(s)`);
    await runScheduledJobs(new Date());
  } catch (err) {
    console.error("[worker] tick failed", err);
  }
}

console.log("[worker] started");
void tick();
setInterval(tick, INTERVAL_MS);
