/**
 * Queues the worker drains. School work (reminders, PDFs, bulk messages) always names its
 * school in the job data, and the worker sets the same Postgres school context before it
 * touches data; only "platform" jobs (heartbeat, cross-school housekeeping) have none.
 */
export const QUEUES = ["platform", "notify", "pdf", "reminders", "bulk"] as const;
export type QueueName = (typeof QUEUES)[number];

export type SchoolJob = { schoolId: string };
export type PlatformJob = { schoolId?: null };

export function needsSchool(queue: QueueName) {
  return queue !== "platform";
}

/** Redis keys always start with the school, so a cache can never mix two schools. */
export function schoolKey(schoolId: string, ...parts: (string | number)[]) {
  if (!/^[0-9a-f-]{36}$/i.test(schoolId)) throw new Error("A school key needs a school id.");
  return ["school", schoolId, ...parts].join(":");
}
