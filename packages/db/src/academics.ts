import { academicYearOf, todayIn } from "@erp/contracts";
import type { Tx } from "./client.js";

/**
 * The school's current academic year. If it has none, the year today falls
 * in where the school is (April to March) is made current, so every school
 * always has one. Run inside db.school(schoolId).
 */
export async function ensureCurrentSession(tx: Tx, schoolId: string) {
  const found = await tx.academicSession.findFirst({ where: { schoolId, status: "current" } });
  if (found) return found;
  const school = await tx.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
  const y = academicYearOf(todayIn(school?.timezone));
  const same = await tx.academicSession.findFirst({ where: { schoolId, name: y.name } });
  if (same) return tx.academicSession.update({ where: { id: same.id }, data: { status: "current" } });
  return tx.academicSession.create({
    data: { schoolId, name: y.name, startsOn: new Date(`${y.startsOn}T00:00:00Z`), endsOn: new Date(`${y.endsOn}T00:00:00Z`), status: "current" },
  });
}
