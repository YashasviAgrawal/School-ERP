import { sql } from "drizzle-orm";
import { db, type Tx } from "./client";
import { scheduleOutboxDrain } from "@/server/core/events/dispatcher-trigger";

/**
 * Layers 2–4 of tenant isolation.
 *
 * Every read/write of school-owned data happens inside one of these helpers.
 * They open a transaction and set per-transaction settings that the
 * PostgreSQL row-level-security policies check (see scripts/rls.sql).
 */

export type TenantScope = {
  schoolId: string;
  userId?: string | null;
};

async function applySettings(
  tx: Tx,
  s: { schoolId?: string | null; userId?: string | null; platform?: boolean },
) {
  await tx.execute(sql`select
    set_config('app.school_id', ${s.schoolId ?? ""}, true),
    set_config('app.user_id', ${s.userId ?? ""}, true),
    set_config('app.platform', ${s.platform ? "on" : "off"}, true)`);
}

/** Run `fn` scoped to exactly one school. A forgotten filter returns nothing. */
export async function withTenant<T>(scope: TenantScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!scope.schoolId) throw new Error("withTenant requires a schoolId");
  const result = await db.transaction(async (tx) => {
    await applySettings(tx, { schoolId: scope.schoolId, userId: scope.userId });
    return fn(tx);
  });
  scheduleOutboxDrain();
  return result;
}

/**
 * Run `fn` with only the user's identity set (no school). Only self-read
 * policies (my guardian links, my staff memberships) return rows.
 */
export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await applySettings(tx, { userId });
    return fn(tx);
  });
}

/**
 * Platform / system scope: crosses schools. Only for the platform console
 * (which must audit with a reason), the identity core at login, the outbox
 * worker and seeding. Never call from admin/teacher/family surfaces.
 */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>, userId?: string | null): Promise<T> {
  const result = await db.transaction(async (tx) => {
    await applySettings(tx, { platform: true, userId: userId ?? null });
    return fn(tx);
  });
  scheduleOutboxDrain();
  return result;
}
