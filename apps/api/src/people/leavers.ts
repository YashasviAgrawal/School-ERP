import { todayIn } from "@erp/contracts";
import type { Prisma } from "@erp/db";
import { dayDate, isoDay } from "../common/school-ctx";
import type { Tx } from "../db/db.module";

/*
 * Leavers (the design's edge case): when a student leaves, the parent "keeps
 * read-only access to past sessions for a period the school sets, and sees
 * no new data". A child who left on or after the cutoff is still in their
 * family's app; once the window passes they are gone, and a parent with no
 * other child here loses their sign-in at the school.
 */

export type LeaverRule = {
  /** the school's window in days (0: none) */
  days: number;
  /** today where the school is */
  today: string;
  /** the earliest leaving day still in the window today */
  cutoff: string;
};

export const addDays = (day: string, n: number) => isoDay(new Date(dayDate(day)!.getTime() + n * 86_400_000))!;

/** The school's rule today. */
export async function leaverRule(tx: Tx, schoolId: string): Promise<LeaverRule> {
  const s = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { leaverDays: true, timezone: true } });
  const today = todayIn(s.timezone);
  return { days: s.leaverDays, today, cutoff: addDays(today, -s.leaverDays) };
}

/** The students a family sees: studying, or left within the window (and not erased). */
export function familyVisible(rule: LeaverRule): Prisma.StudentWhereInput {
  if (rule.days <= 0) return { status: "active" };
  return { OR: [{ status: "active" }, { status: { in: ["left", "tc_issued"] }, erasedAt: null, leftOn: { gte: dayDate(rule.cutoff)! } }] };
}

/** A leaver's window: the leaving day and the last day their family can see past records; null while studying or once it has passed. */
export function leftWindow(s: { status: string; leftOn: Date | null; erasedAt?: Date | null }, rule: LeaverRule): { on: string; until: string } | null {
  if (s.status === "active" || !s.leftOn || s.erasedAt || rule.days <= 0) return null;
  const on = isoDay(s.leftOn)!;
  const until = addDays(on, rule.days);
  return until >= rule.today ? { on, until } : null;
}
