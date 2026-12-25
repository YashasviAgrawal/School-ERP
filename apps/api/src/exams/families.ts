import type { Tx } from "../db/db.module";

/**
 * The people to tell about sections' news: every active student's parents,
 * and the student themselves where they have the app login, each with the
 * student they are told about. Only people whose membership and account
 * still work are kept.
 */
export async function familiesOf(tx: Tx, schoolId: string, sectionIds: string[]): Promise<Map<string, string>> {
  const people = new Map<string, string>();
  if (!sectionIds.length) return people;
  const enrolments = await tx.enrolment.findMany({
    where: { schoolId, sectionId: { in: sectionIds }, status: { not: "left" }, student: { status: "active" } },
    select: { student: { select: { id: true, admissionNo: true, guardians: { select: { userId: true } } } } },
  });
  const logins = await tx.studentLogin.findMany({
    where: { schoolId, admissionNo: { in: enrolments.map((e) => e.student.admissionNo) } },
    select: { admissionNo: true, userId: true },
  });
  const userOf = new Map(logins.map((l) => [l.admissionNo, l.userId]));
  for (const e of enrolments) {
    for (const g of e.student.guardians) if (!people.has(g.userId)) people.set(g.userId, e.student.id);
    const u = userOf.get(e.student.admissionNo);
    if (u) people.set(u, e.student.id);
  }
  const working = new Set(
    (
      await tx.membership.findMany({
        where: { schoolId, userId: { in: [...people.keys()] }, status: "active", user: { active: true } },
        select: { userId: true },
      })
    ).map((m) => m.userId),
  );
  for (const u of [...people.keys()]) if (!working.has(u)) people.delete(u);
  return people;
}

/** "Aarav, Kavya and Rohan" or "Aarav, Kavya and 3 more" (`total` when the list is a sample). */
export function listNames(names: string[], total = names.length) {
  const shown = names.slice(0, 3);
  const more = total - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length <= 1) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
