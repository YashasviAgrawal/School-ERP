import { and, eq, inArray, isNull } from "drizzle-orm";
import { on } from "@/server/core/events/bus";
import { todayISO } from "@/lib/dates";
import { guardianLinks, students } from "./schema";
import { closeGuardianAccess, getStudent, updateStudent } from "./students";

/**
 * Parents of a child who leaves keep read-only access for a while (Settings →
 * "Leaver access"). This covers every way a child can leave: a TC mid-year,
 * "leaving" at rollover, or finishing the final class.
 */
on("StudentLeft", "people.closeGuardianAccess", async ({ tx, schoolId }, { studentId, date }) => {
  // A late event must not undo a readmission that happened in the meantime.
  const [s] = await tx.select({ status: students.status }).from(students).where(and(eq(students.schoolId, schoolId), eq(students.id, studentId)));
  if (!s || s.status === "active") return;
  await closeGuardianAccess(tx, schoolId, [studentId], date);
});

on("SessionMadeCurrent", "people.closeLeaverAccess", async ({ tx, schoolId }) => {
  const leavers = await tx
    .selectDistinct({ id: students.id, leftAt: students.leftAt })
    .from(students)
    .innerJoin(guardianLinks, and(eq(guardianLinks.studentId, students.id), eq(guardianLinks.active, true)))
    .where(and(eq(students.schoolId, schoolId), inArray(students.status, ["left", "alumni"]), isNull(students.deletedAt)));
  const byDate = new Map<string, string[]>();
  for (const l of leavers) {
    const d = l.leftAt ?? todayISO();
    byDate.set(d, [...(byDate.get(d) ?? []), l.id]);
  }
  for (const [date, ids] of byDate) await closeGuardianAccess(tx, schoolId, ids, date);
});

/**
 * Doc: ProfileCorrectionApproved → the profile is updated. The values were checked when
 * the request was approved; the change is audited under the person who approved it.
 */
on("ProfileCorrectionApproved", "people.applyCorrection", async ({ tx, schoolId }, { studentId, changes, by }) => {
  const s = await getStudent(tx, schoolId, studentId);
  if (!s) return;
  await updateStudent(tx, { schoolId, userId: by.userId, name: by.name }, studentId, { firstName: s.firstName, ...changes } as Parameters<typeof updateStudent>[3]);
});
