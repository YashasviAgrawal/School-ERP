import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { on } from "@/server/core/events/bus";
import { notify } from "@/server/core/notifications";
import { guardianLinks, students } from "@/server/core/people/schema";
import { fmtDate } from "@/lib/dates";
import { applyApprovedLeave, sectionInfo } from "./service";

async function familiesOf(tx: Tx, schoolId: string, studentIds: string[]) {
  return tx
    .select({ userId: guardianLinks.userId, studentId: guardianLinks.studentId, firstName: students.firstName })
    .from(guardianLinks)
    .innerJoin(students, eq(students.id, guardianLinks.studentId))
    .where(and(eq(guardianLinks.schoolId, schoolId), eq(guardianLinks.active, true), inArray(guardianLinks.studentId, studentIds)));
}

/** Doc: "Parents of absent students get a notification the same day." */
on("StudentMarkedAbsent", "notifications.absenceAlert", async ({ tx, schoolId }, { date, sectionId, studentIds }) => {
  const section = await sectionInfo(tx, schoolId, sectionId);
  for (const f of await familiesOf(tx, schoolId, studentIds)) {
    await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
      audience: "family",
      type: "attendance.absent",
      title: `${f.firstName} is marked absent today`,
      body: `Class ${section.label} · ${fmtDate(date, "long")}. If this is a mistake, please tell the class teacher.`,
      tone: "warning",
      link: `/family/attendance?month=${date.slice(0, 7)}`,
      data: { date, sectionId },
    });
  }
});

/** A same-day correction after the family was already told. */
on("StudentAbsenceWithdrawn", "notifications.absenceCorrected", async ({ tx, schoolId }, { date, studentIds }) => {
  for (const f of await familiesOf(tx, schoolId, studentIds)) {
    await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
      audience: "family",
      type: "attendance.corrected",
      title: `Correction: ${f.firstName} is in school today`,
      body: `The class teacher updated today's attendance (${fmtDate(date, "dayMonth")}). Sorry for the earlier alert.`,
      tone: "success",
      link: `/family/attendance?month=${date.slice(0, 7)}`,
    });
  }
});

/** Doc: LeaveApproved turns today's "Absent" into "Leave" and pre-fills the coming days. */
on("LeaveApproved", "attendance.applyLeave", async ({ tx, schoolId }, { studentId, fromDate, toDate }) => {
  await applyApprovedLeave(tx, schoolId, studentId, fromDate, toDate);
});
