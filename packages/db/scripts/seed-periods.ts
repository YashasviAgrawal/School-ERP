import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Attendance every period at St. Anthony's: Class 7 takes a roll each period
 * as well as the morning register (the design's "period-wise attendance for
 * senior classes"). 7 A's last three school days have every period's roll,
 * taken by the period's teacher from the morning register: absent and on
 * leave stay so, everyone else was there. On the latest of them one child who
 * was at the morning register missed the period after lunch, and the parents
 * were told. Today's rolls are left for the teachers to take.
 *
 * A school that already has rolls is left as it is.
 */

const IST_MS = 330 * 60_000;
const weekday = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const clock = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, "0")} ${min < 720 ? "am" : "pm"}`;

export async function seedPeriods() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.periodRoll.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const seven = await tx.schoolClass.findFirst({ where: { schoolId, sessionId: year.id, name: "Class 7" }, select: { id: true } });
        if (!seven) return null;
        await tx.schoolClass.update({ where: { id: seven.id }, data: { periodAttendance: true } });
        const section = await tx.section.findFirst({ where: { schoolId, classId: seven.id, name: "A" }, select: { id: true } });
        if (!section) return null;

        const [slots, wings, days] = await Promise.all([
          tx.timetableSlot.findMany({
            where: { schoolId, sectionId: section.id },
            select: {
              day: true,
              periodNo: true,
              label: true,
              subject: { select: { name: true } },
              membership: { select: { user: { select: { id: true, name: true } } } },
            },
          }),
          tx.bellSchedule.findMany({ where: { schoolId, sessionId: year.id }, include: { periods: true, classes: { select: { id: true } } } }),
          tx.attendanceDay.findMany({
            where: { schoolId, sectionId: section.id, date: { lt: new Date(`${new Date(Date.now() + IST_MS).toISOString().slice(0, 10)}T00:00:00Z`) } },
            orderBy: { date: "desc" },
            take: 3,
            include: { records: { include: { student: { select: { id: true, name: true, admissionNo: true } } } } },
          }),
        ]);
        const wing = wings.find((w) => w.classes.some((k) => k.id === seven.id)) ?? wings[0];
        const timeOf = (no: number) => wing?.periods.find((p) => p.periodNo === no);
        let rolls = 0;
        let missed: { name: string; studentId: string; periodNo: number; subject: string | null; at: number; date: string } | null = null;

        for (const [i, d] of days.entries()) {
          const date = d.date.toISOString().slice(0, 10);
          const todays = slots.filter((s) => s.day === weekday(date) && (s.subject || s.label) && timeOf(s.periodNo)).sort((a, b) => a.periodNo - b.periodNo);
          if (!todays.length) continue;
          // the latest day: the child third on the roll who was in this morning misses the first period after lunch
          const there = d.records.filter((r) => r.status === "present").sort((a, b) => a.student.admissionNo.localeCompare(b.student.admissionNo));
          const afterLunch = todays.find((s) => timeOf(s.periodNo)!.startMin >= 12 * 60) ?? todays[todays.length - 1]!;
          const misser = i === 0 ? there[2] : undefined;
          for (const s of todays) {
            const t = timeOf(s.periodNo)!;
            const takenAt = new Date(Date.parse(`${date}T00:00:00Z`) + (t.startMin + 4) * 60_000 - IST_MS);
            const marks = d.records.flatMap((r) => {
              if (r.status === "absent" || r.status === "leave") return [{ studentId: r.studentId, status: r.status }];
              if (misser && r.studentId === misser.studentId && s === afterLunch) return [{ studentId: r.studentId, status: "absent" as const }];
              return [];
            });
            const count = (st: string) => marks.filter((m) => m.status === st).length;
            const subject = s.subject?.name ?? s.label ?? null;
            const roll = await tx.periodRoll.create({
              data: {
                schoolId,
                sectionId: section.id,
                date: d.date,
                periodNo: s.periodNo,
                subject,
                present: d.records.length - marks.length,
                absent: count("absent"),
                late: 0,
                leave: count("leave"),
                takenBy: s.membership?.user.id ?? null,
                takenByName: s.membership?.user.name ?? null,
                takenAt,
              },
            });
            await tx.periodMark.createMany({
              data: marks.map((m) => ({
                schoolId,
                rollId: roll.id,
                studentId: m.studentId,
                date: d.date,
                periodNo: s.periodNo,
                status: m.status,
                markedAt: takenAt,
                alertedAt: misser && m.studentId === misser.studentId ? new Date(takenAt.getTime() + 6 * 60_000) : null,
              })),
            });
            if (misser && s === afterLunch)
              missed = { name: misser.student.name, studentId: misser.studentId, periodNo: s.periodNo, subject, at: t.startMin, date };
            rolls++;
          }
        }

        // what the parents were told
        if (missed) {
          const guardians = await tx.studentGuardian.findMany({ where: { schoolId, studentId: missed.studentId }, select: { userId: true } });
          const parents = await tx.membership.findMany({
            where: { schoolId, status: "active", userId: { in: guardians.map((g) => g.userId) }, role: { key: "parent" } },
            select: { userId: true },
          });
          const when = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
            new Date(`${missed.date}T00:00:00Z`),
          );
          const createdAt = new Date(Date.parse(`${missed.date}T00:00:00Z`) + (missed.at + 10) * 60_000 - IST_MS);
          for (const p of parents) {
            await tx.notification.create({
              data: {
                schoolId,
                userId: p.userId,
                category: "attendance",
                title: `${missed.name.split(" ")[0]} missed a period today`,
                body: `${missed.name} (7 A) was at school this morning but wasn't in period ${missed.periodNo} (${[missed.subject, clock(missed.at)].filter(Boolean).join(" at ")}) today, ${when}. If you didn't know, please call the school.`,
                data: { studentId: missed.studentId, date: missed.date, kind: "period" },
                createdAt,
              },
            });
          }
        }
        return { rolls, missed: missed?.name ?? null };
      },
      { timeoutMs: 60_000 },
    );
    if (made) console.log(`  every period: Class 7 takes a roll each period; ${made.rolls} rolls in 7 A${made.missed ? `, ${made.missed} missed one` : ""}`);
  } finally {
    await db.disconnect();
  }
}
