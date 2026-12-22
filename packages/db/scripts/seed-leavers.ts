import { createDb } from "../src/client";
import { ownerUrl } from "./urls";

/*
 * The design's leavers rule, so the app has a family to show it: Tara Mathur
 * (SA-2026-011, Class 6 A at St. Anthony's) left ten days ago when the family
 * moved to Bengaluru. Her father Naveen Mathur (+91 98290 20091) still signs
 * in and sees her past attendance, results and fee receipts until the
 * school's window (90 days) closes; the timetable, the diary and requests are
 * gone for her, and nothing new reaches him.
 *
 * Her marks after the leaving day are taken out, as if she had not been on
 * the register. A school where she has already left is left as it is.
 */
export const TARA = { admissionNo: "SA-2026-011", father: "+919829020091", daysAgo: 10, reason: "Family moved to Bengaluru" } as const;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

export async function seedLeavers() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true, timezone: true } }));
    if (!school) return;
    const schoolId = school.id;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: school.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const leftOn = new Date(day(today).getTime() - TARA.daysAgo * 86_400_000).toISOString().slice(0, 10);
    const done = await db.school(schoolId, async (tx) => {
      const tara = await tx.student.findFirst({ where: { schoolId, admissionNo: TARA.admissionNo, status: "active" }, select: { id: true } });
      if (!tara) return false;
      await tx.student.update({ where: { id: tara.id }, data: { status: "left", leftOn: day(leftOn), leftReason: TARA.reason } });
      await tx.enrolment.updateMany({ where: { schoolId, studentId: tara.id, session: { status: "current" } }, data: { status: "left" } });
      await tx.enrolment.deleteMany({ where: { schoolId, studentId: tara.id, session: { status: "upcoming" } } });

      // off the registers after her last day: the day's counts go down with her mark
      const after = await tx.attendanceRecord.findMany({
        where: { schoolId, studentId: tara.id, date: { gt: day(leftOn) } },
        select: { id: true, dayId: true, status: true },
      });
      for (const r of after) {
        await tx.attendanceDay.update({ where: { id: r.dayId }, data: { [r.status]: { decrement: 1 } } });
        await tx.attendanceRecord.delete({ where: { id: r.id } });
      }
      await tx.periodMark.deleteMany({ where: { schoolId, studentId: tara.id, date: { gt: day(leftOn) } } });
      return true;
    });
    if (done) console.log(`Leavers: Tara Mathur (${TARA.admissionNo}) left on ${leftOn}; her father ${TARA.father} keeps past records for 90 days`);
  } finally {
    await db.disconnect();
  }
}
