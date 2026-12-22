import { createDb } from "../src/client";
import { ensureCurrentSession } from "../src/academics";
import { ownerUrl } from "./urls";

/*
 * Cover for an absent teacher at St. Anthony's, so the panel and the
 * teacher's app have something to show: Farah Siddiqui (Science) is away
 * unwell on the demo day (today, or the next school day). Each of her periods
 * goes to a colleague who is free then, those who teach the section first and
 * the lightest day next, as the panel's own suggestions do; Sunita Verma takes
 * the last one, and the second is left for the office to arrange. Each
 * colleague has the message the panel would have sent.
 *
 * School days skip Sundays and the school's holidays. A school that already
 * has absences is left as it is.
 */

const IST_MS = 330 * 60_000;
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const weekday = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const clock = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, "0")} ${min < 720 ? "am" : "pm"}`;
const label = (className: string, section: string) => `${className.replace(/^Class /, "")} ${section}`;

export async function seedCover() {
  const db = createDb(ownerUrl(), { max: 2 });
  try {
    const school = await db.platform((tx) => tx.school.findFirst({ where: { code: "STANTHONY" }, select: { id: true } }));
    if (!school) return;
    const schoolId = school.id;
    const made = await db.school(
      schoolId,
      async (tx) => {
        if (await tx.staffAbsence.count({ where: { schoolId } })) return null;
        const year = await ensureCurrentSession(tx, schoolId);
        const staff = await tx.membership.findMany({
          where: { schoolId, status: "active", role: { key: "teacher" } },
          select: { id: true, userId: true, user: { select: { name: true } } },
        });
        const byName = new Map(staff.map((m) => [m.user.name, m]));
        const away = byName.get("Farah Siddiqui");
        const sunita = byName.get("Sunita Verma");
        if (!away || !sunita) return null;

        const [slots, assignments, holidays, wings] = await Promise.all([
          tx.timetableSlot.findMany({
            where: { schoolId, section: { class: { sessionId: year.id } } },
            select: {
              sectionId: true,
              day: true,
              periodNo: true,
              membershipId: true,
              label: true,
              subject: { select: { name: true } },
              section: { select: { name: true, classId: true, class: { select: { name: true } } } },
            },
          }),
          tx.teacherAssignment.findMany({ where: { schoolId, section: { class: { sessionId: year.id } } }, select: { membershipId: true, sectionId: true } }),
          tx.holiday.findMany({ where: { schoolId, sessionId: year.id }, select: { startsOn: true, endsOn: true, classIds: true } }),
          tx.bellSchedule.findMany({ where: { schoolId, sessionId: year.id }, include: { periods: true, classes: { select: { id: true } } } }),
        ]);
        const timeOf = (classId: string, periodNo: number) => {
          const w = wings.find((x) => x.classes.some((k) => k.id === classId)) ?? wings[0];
          const p = w?.periods.find((x) => x.periodNo === periodNo);
          return p ? { start: p.startMin, end: p.endMin } : null;
        };
        const closed = (d: string) =>
          weekday(d) === 7 ||
          holidays.some((h) => h.startsOn.toISOString().slice(0, 10) <= d && d <= h.endsOn.toISOString().slice(0, 10) && !h.classIds.length);

        // the demo day: today, or the next school day on which she teaches
        let date = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        for (let i = 0; i < 14 && (closed(date) || !slots.some((s) => s.day === weekday(date) && s.membershipId === away.id)); i++) date = addDays(date, 1);
        const today = slots
          .filter((s) => s.day === weekday(date))
          .map((s) => ({ ...s, time: timeOf(s.section.classId, s.periodNo) }))
          .filter((s): s is typeof s & { time: { start: number; end: number } } => !!s.time);
        const hers = today.filter((s) => s.membershipId === away.id).sort((a, b) => a.time.start - b.time.start);
        if (!hers.length) return null;

        const teaches = new Map<string, Set<string>>();
        for (const x of [...slots, ...assignments])
          if (x.membershipId) teaches.set(x.membershipId, (teaches.get(x.membershipId) ?? new Set()).add(x.sectionId));
        const covers: { slot: (typeof hers)[number]; coverId: string }[] = [];
        const busy = (who: string, t: { start: number; end: number }) =>
          today.some((s) => s.membershipId === who && s.time.start < t.end && t.start < s.time.end) ||
          covers.some((c) => c.coverId === who && c.slot.time.start < t.end && t.start < c.slot.time.end);
        const load = (who: string) => today.filter((s) => s.membershipId === who).length + covers.filter((c) => c.coverId === who).length;

        for (const [i, slot] of hers.entries()) {
          if (i === 1 && hers.length > 2) continue; // left for the office to arrange
          const last = i === hers.length - 1;
          const free = staff.filter((m) => m.id !== away.id && !busy(m.id, slot.time));
          const ranked = free.sort(
            (a, b) =>
              Number(!teaches.get(a.id)?.has(slot.sectionId)) - Number(!teaches.get(b.id)?.has(slot.sectionId)) ||
              load(a.id) - load(b.id) ||
              a.user.name.localeCompare(b.user.name),
          );
          const pick = last && free.some((m) => m.id === sunita.id) ? sunita : ranked.find((m) => m.id !== sunita.id);
          if (pick) covers.push({ slot, coverId: pick.id });
        }

        const absence = await tx.staffAbsence.create({
          data: { schoolId, membershipId: away.id, date: day(date), reason: "Unwell", createdByName: "Dr. Rajesh Mehta" },
        });
        if (covers.length)
          await tx.periodCover.createMany({
            data: covers.map((c) => ({
              schoolId,
              absenceId: absence.id,
              date: day(date),
              sectionId: c.slot.sectionId,
              periodNo: c.slot.periodNo,
              coverId: c.coverId,
            })),
          });

        // what each colleague was told
        const todayIst = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
        const when = date === todayIst ? "today" : date === addDays(todayIst, 1) ? "tomorrow" : "on the next school day";
        for (const m of staff) {
          const mine = covers.filter((c) => c.coverId === m.id).map((c) => c.slot);
          if (!mine.length) continue;
          const what = (s: (typeof mine)[number]) => [label(s.section.class.name, s.section.name), s.subject?.name ?? s.label].filter(Boolean).join(" ");
          await tx.notification.create({
            data: {
              schoolId,
              userId: m.userId,
              category: "notice",
              urgent: when === "today",
              title: `Cover ${when}: ${mine.length === 1 ? what(mine[0]!) : `${mine.length} periods`}`,
              body: `For Farah Siddiqui: ${mine.map((s) => `period ${s.periodNo}, ${clock(s.time.start)} to ${clock(s.time.end)}, ${what(s)}`).join("; ")}.`,
              data: { coverDate: date },
            },
          });
        }
        return { date, covered: covers.length, of: hers.length };
      },
      { timeoutMs: 60_000 },
    );
    if (made) console.log(`Cover: Farah Siddiqui away on ${made.date}, ${made.covered} of ${made.of} periods covered`);
  } finally {
    await db.disconnect();
  }
}
