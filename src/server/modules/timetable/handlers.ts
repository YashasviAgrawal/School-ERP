import { and, eq, inArray, sql } from "drizzle-orm";
import { registerRolloverCopier } from "@/server/core/academics/rollover";
import { subjects } from "@/server/core/academics/schema";
import { bellPeriods, bellSchedules, timetableSlots } from "./schema";

/** Doc: "Rollover copies the bell schedule." Classes are school-wide, so class lists carry over as they are. */
registerRolloverCopier({
  key: "timetable.bells",
  label: "Bell schedules (periods and timings)",
  async copy(tx, { schoolId, fromSessionId, toSessionId }) {
    const [has] = await tx.select({ n: sql<number>`count(*)::int` }).from(bellSchedules).where(eq(bellSchedules.sessionId, toSessionId));
    if (has.n) return 0;
    const from = await tx.select().from(bellSchedules).where(and(eq(bellSchedules.schoolId, schoolId), eq(bellSchedules.sessionId, fromSessionId)));
    if (!from.length) return 0;
    const rows = await tx.select().from(bellPeriods).where(inArray(bellPeriods.scheduleId, from.map((s) => s.id)));
    for (const s of from) {
      const [{ id }] = await tx
        .insert(bellSchedules)
        .values({ schoolId, sessionId: toSessionId, name: s.name, isDefault: s.isDefault, classIds: s.classIds, days: s.days })
        .returning({ id: bellSchedules.id });
      const mine = rows.filter((r) => r.scheduleId === s.id);
      if (mine.length)
        await tx.insert(bellPeriods).values(mine.map((r) => ({ schoolId, scheduleId: id, position: r.position, kind: r.kind, periodNo: r.periodNo, label: r.label, startTime: r.startTime, endTime: r.endTime })));
    }
    return from.length;
  },
});

/**
 * The week's lessons, as a starting point for next year: same subject (matched by
 * name within the class) and same teacher. Only sections that have no timetable yet.
 */
registerRolloverCopier({
  key: "timetable.slots",
  label: "Class timetables (as a draft to adjust)",
  async copy(tx, { schoolId, fromSessionId, toSessionId, sectionMap }) {
    const [fromSubs, toSubs, taken] = await Promise.all([
      tx.select({ id: subjects.id, classId: subjects.classId, name: subjects.name }).from(subjects).where(eq(subjects.sessionId, fromSessionId)),
      tx.select({ id: subjects.id, classId: subjects.classId, name: subjects.name }).from(subjects).where(eq(subjects.sessionId, toSessionId)),
      tx.selectDistinct({ sectionId: timetableSlots.sectionId }).from(timetableSlots).where(eq(timetableSlots.sessionId, toSessionId)),
    ]);
    const key = (s: { classId: string; name: string }) => `${s.classId}:${s.name.toLowerCase()}`;
    const toByKey = new Map(toSubs.map((s) => [key(s), s.id]));
    const subMap = new Map(fromSubs.map((s) => [s.id, toByKey.get(key(s))]));
    const busy = new Set(taken.map((t) => t.sectionId));
    const slots = await tx.select().from(timetableSlots).where(and(eq(timetableSlots.schoolId, schoolId), eq(timetableSlots.sessionId, fromSessionId)));
    const rows = slots
      .map((s) => ({ s, sectionId: sectionMap.get(s.sectionId) }))
      .filter((x): x is { s: (typeof slots)[number]; sectionId: string } => !!x.sectionId && !busy.has(x.sectionId))
      .map(({ s, sectionId }) => ({
        schoolId,
        sessionId: toSessionId,
        sectionId,
        day: s.day,
        periodNo: s.periodNo,
        subjectId: s.subjectId ? (subMap.get(s.subjectId) ?? null) : null,
        staffId: s.staffId,
        label: s.label,
      }))
      .filter((r) => r.subjectId || r.label);
    for (let i = 0; i < rows.length; i += 1000) await tx.insert(timetableSlots).values(rows.slice(i, i + 1000));
    return rows.length;
  },
});
