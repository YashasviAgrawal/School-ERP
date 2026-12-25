import type { Db } from "../db/db.module";

export type PlatformVisit = {
  platformUserId: string;
  schoolId: string;
  /** why the platform team opened the school (required, shown to the school) */
  reason: string;
  access?: "read" | "write";
  method?: string;
  path?: string;
  ip?: string | null;
  requestId?: string | null;
};

/**
 * Lock 1 of the tech plan: when the console opens a school, it is written
 * down. The row is in the school's own table (with the school set, as for any
 * school write), so the school sees who visited and why. The console's
 * PlatformSchoolGuard (Module 4) calls this before any school data is read.
 */
export async function logPlatformVisit(db: Db, v: PlatformVisit) {
  const reason = v.reason.trim();
  if (reason.length < 5) throw new Error("A platform visit needs a reason of at least 5 characters.");
  return db.school(v.schoolId, (tx) =>
    tx.platformAccessLog.create({
      data: {
        schoolId: v.schoolId,
        platformUserId: v.platformUserId,
        reason: reason.slice(0, 500),
        access: v.access ?? "read",
        method: v.method ?? null,
        path: v.path?.slice(0, 300) ?? null,
        ip: v.ip ?? null,
        requestId: v.requestId ?? null,
      },
    }),
  );
}
