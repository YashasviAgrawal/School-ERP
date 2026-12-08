import type { Tx } from "@/server/db/client";

/**
 * Modules seed their own defaults for a new school (grading scale, request
 * types, notification templates…) by registering here. Onboarding runs them all.
 */
type Seeder = (tx: Tx, schoolId: string) => Promise<void>;
const g = globalThis as unknown as { __vpsSchoolSeeders?: Map<string, Seeder> };
const seeders = (g.__vpsSchoolSeeders ??= new Map());

export function registerSchoolSeeder(name: string, fn: Seeder) {
  seeders.set(name, fn);
}

export async function runSchoolSeeders(tx: Tx, schoolId: string) {
  for (const [, fn] of seeders) await fn(tx, schoolId);
}
