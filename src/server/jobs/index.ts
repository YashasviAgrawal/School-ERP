/**
 * Scheduled jobs registry. Modules add jobs here (e.g. diary digest at the
 * school's digest time, reminders for requests waiting too long).
 */
type Job = { name: string; everyMinutes: number; run: (now: Date) => Promise<void> };

const g = globalThis as unknown as { __vpsJobs?: { jobs: Job[]; lastRun: Map<string, number> } };
const state = (g.__vpsJobs ??= { jobs: [], lastRun: new Map() });

export function registerJob(job: Job) {
  state.jobs = state.jobs.filter((j) => j.name !== job.name);
  state.jobs.push(job);
}

export async function runScheduledJobs(now: Date) {
  for (const job of state.jobs) {
    const last = state.lastRun.get(job.name) ?? 0;
    if (now.getTime() - last < job.everyMinutes * 60_000) continue;
    state.lastRun.set(job.name, now.getTime());
    try {
      await job.run(now);
    } catch (err) {
      console.error(`[jobs] ${job.name} failed`, err);
    }
  }
}
