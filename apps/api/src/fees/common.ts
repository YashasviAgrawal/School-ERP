import { todayIn } from "@erp/contracts";
import { Errors } from "../common/errors";
import type { SchoolCtx } from "../common/school-ctx";
import type { Tx } from "../db/db.module";

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "10 Oct" */
export const dayMonth = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

/** Today where the school is. */
export async function schoolToday(tx: Tx, schoolId: string) {
  const s = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  return todayIn(s.timezone);
}

/** The family members who hear about a child: everyone linked to them as a parent or guardian. */
export async function parentsOf(tx: Tx, schoolId: string, studentIds: string[]) {
  const rows = await tx.studentGuardian.findMany({ where: { schoolId, studentId: { in: studentIds } }, select: { studentId: true, userId: true } });
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.studentId, [...(out.get(r.studentId) ?? []), r.userId]);
  return out;
}

/** Family routes need the school to have fees in its plan. */
export function familyFees(c: SchoolCtx) {
  if (!c.who.modules.includes("fees")) throw Errors.moduleOff("Fees");
  if (c.who.audience === "staff") throw Errors.notFound("Student");
}
