import { createDb } from "../src/client";
import { ownerUrl } from "./urls";

/*
 * The design's edge case "Teacher is also a parent in the same school: the
 * teacher app for work, the student/parent app for their child; one account,
 * two scopes." Sunita Verma, who teaches Mathematics in Classes 6 and 7 at
 * St. Anthony's, is also the mother of Riya Khandelwal (SA-2026-037, Class
 * 5 A). One phone number, two roles there: she picks Teacher or Parent on the
 * app's first screen, and Home switches between them in one tap.
 *
 * A school where the link is already there is left as it is.
 */
export const TEACHER_PARENT = { phone: "+919810000005", admissionNo: "SA-2026-037", relation: "mother" } as const;

export async function seedTeacherParent() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    const user = await db.platform((tx) => tx.user.findUnique({ where: { phone: TEACHER_PARENT.phone }, select: { id: true } }));
    if (!school || !user) return;
    const schoolId = school.id;
    const linked = await db.school(schoolId, async (tx) => {
      const child = await tx.student.findFirst({ where: { schoolId, admissionNo: TEACHER_PARENT.admissionNo, status: "active" }, select: { id: true } });
      if (!child) return false;
      if (await tx.studentGuardian.findFirst({ where: { schoolId, studentId: child.id, userId: user.id } })) return false;
      const parentRole = await tx.role.findFirstOrThrow({ where: { schoolId, key: "parent" }, select: { id: true } });
      await tx.studentGuardian.create({ data: { schoolId, studentId: child.id, userId: user.id, relation: TEACHER_PARENT.relation, primary: false } });
      await tx.membership.upsert({
        where: { schoolId_userId_roleId: { schoolId, userId: user.id, roleId: parentRole.id } },
        create: { schoolId, userId: user.id, roleId: parentRole.id },
        update: { status: "active" },
      });
      return true;
    });
    if (linked) console.log("Teacher who is also a parent: Sunita Verma, mother of Riya Khandelwal (5 A)");
  } finally {
    await db.disconnect();
  }
}
