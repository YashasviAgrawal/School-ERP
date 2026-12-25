import { createDb } from "../src/client";
import { ownerUrl } from "./urls";

/*
 * The design's edge case, so "Link a child" has a family to show: Manoj Jain
 * (+91 98290 20021) is Kunal's father at St. Anthony's; his daughter Myra is
 * in Class 1 A at Green Valley, where the office has only her mother Priya
 * Jain's number. Manoj adds himself from Account > Link a child with Myra's
 * admission number GV-2026-101 and date of birth 12-06-2019; the code goes to
 * Priya's phone.
 *
 * A school that already has Myra is left as it is.
 */
export const MYRA = { admissionNo: "GV-2026-101", dateOfBirth: "2019-06-12", mother: "+919829029001" } as const;

export async function seedLink() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "GREENVALLEY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const priya = await db.platform((tx) =>
      tx.user.upsert({ where: { phone: MYRA.mother }, create: { name: "Priya Jain", phone: MYRA.mother }, update: {}, select: { id: true } }),
    );
    const made = await db.school(schoolId, async (tx) => {
      if (await tx.student.findFirst({ where: { schoolId, admissionNo: MYRA.admissionNo }, select: { id: true } })) return false;
      const section = await tx.section.findFirst({
        where: { schoolId, name: "A", class: { name: "Class 1", session: { status: "current" } } },
        select: { id: true, class: { select: { sessionId: true } } },
      });
      const role = await tx.role.findFirst({ where: { schoolId, key: "parent" }, select: { id: true } });
      if (!section || !role) return false;
      const last = await tx.enrolment.findFirst({ where: { schoolId, sectionId: section.id }, orderBy: { rollNo: "desc" }, select: { rollNo: true } });
      const myra = await tx.student.create({
        data: { schoolId, admissionNo: MYRA.admissionNo, name: "Myra Jain", gender: "female", dateOfBirth: new Date(`${MYRA.dateOfBirth}T00:00:00Z`) },
      });
      await tx.enrolment.create({
        data: { schoolId, studentId: myra.id, sessionId: section.class.sessionId, sectionId: section.id, rollNo: (last?.rollNo ?? 0) + 1 },
      });
      await tx.studentGuardian.create({ data: { schoolId, studentId: myra.id, userId: priya.id, relation: "mother", primary: true } });
      if (!(await tx.membership.findFirst({ where: { schoolId, userId: priya.id, roleId: role.id }, select: { id: true } })))
        await tx.membership.create({ data: { schoolId, userId: priya.id, roleId: role.id } });
      return true;
    });
    if (made) console.log(`Link a child: Myra Jain at Green Valley with only her mother's number (${MYRA.admissionNo})`);
  } finally {
    await db.disconnect();
  }
}
