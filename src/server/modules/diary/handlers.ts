import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { withSystem, withTenant } from "@/server/db/tenant";
import { on } from "@/server/core/events/bus";
import { notify } from "@/server/core/notifications";
import { getSetting } from "@/server/core/settings";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { schools } from "@/server/core/platform/schema";
import { registerJob } from "@/server/jobs";
import { todayISO } from "@/lib/dates";
import { nowMinutes, toMinutes } from "@/lib/timetable";
import { diaryDigests, diaryEntries } from "./schema";
import { familiesOfSections, getEntry, sectionDiary, summarize, TYPE_LABEL } from "./service";

/**
 * Doc: "Parents get one daily digest at the school's set time" — one notification per
 * child, not one per entry. Runs every few minutes; the first run after the digest
 * time claims the day (a unique row) so it is never sent twice.
 */
export async function digestFor(tx: Tx, schoolId: string, timeZone: string, now: Date) {
  const modules = await loadEnabledModules(tx, schoolId);
  if (!modules.has("diary")) return null;
  const at = await getSetting(tx, schoolId, "diary.digestTime");
  if (nowMinutes(timeZone, now) < toMinutes(at)) return null;
  const date = todayISO(timeZone, now);
  const [claimed] = await tx.insert(diaryDigests).values({ schoolId, date }).onConflictDoNothing().returning({ id: diaryDigests.id });
  if (!claimed) return null;

  const posted = await tx
    .selectDistinct({ sectionId: diaryEntries.sectionId })
    .from(diaryEntries)
    .where(and(eq(diaryEntries.schoolId, schoolId), eq(diaryEntries.date, date)));
  const sectionIds = posted.map((p) => p.sectionId);
  const bySection = new Map<string, Awaited<ReturnType<typeof sectionDiary>>>();
  for (const id of sectionIds) {
    const list = await sectionDiary(tx, schoolId, id, date);
    if (list.length) bySection.set(id, list);
  }
  const families = await familiesOfSections(tx, schoolId, [...bySection.keys()], date);
  for (const f of families) {
    const list = bySection.get(f.sectionId)!;
    await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
      audience: "family",
      type: "diary.digest",
      title: `Today's diary for ${f.firstName}`,
      body: summarize(list),
      hi: { title: `${f.firstName} की आज की डायरी`, body: summarize(list) },
      link: `/family/diary?date=${date}`,
      tone: "info",
      data: { date, sectionId: f.sectionId },
    });
  }
  await tx.update(diaryDigests).set({ families: families.length }).where(eq(diaryDigests.id, claimed.id));
  return { date, families: families.length, sections: bySection.size };
}

export async function sendDiaryDigests(now = new Date(), onlySchoolIds?: string[]) {
  const list = await withSystem((tx) =>
    tx
      .select({ id: schools.id, timeZone: schools.timeZone })
      .from(schools)
      .where(and(eq(schools.status, "active"), onlySchoolIds ? inArray(schools.id, onlySchoolIds) : undefined)),
  );
  let families = 0;
  for (const s of list) {
    const r = await withTenant({ schoolId: s.id }, (tx) => digestFor(tx, s.id, s.timeZone, now));
    families += r?.families ?? 0;
  }
  return families;
}

registerJob({ name: "diary.digest", everyMinutes: 5, run: (now) => sendDiaryDigests(now).then(() => undefined) });

/**
 * Something posted for a day whose digest has already gone out would otherwise reach
 * nobody, so those families hear about it straight away.
 */
on("DiaryPosted", "notifications.diaryLate", async ({ tx, schoolId }, { entryId, sectionId, date }) => {
  const [sent] = await tx.select({ id: diaryDigests.id }).from(diaryDigests).where(and(eq(diaryDigests.schoolId, schoolId), eq(diaryDigests.date, date)));
  if (!sent) return;
  const e = await getEntry(tx, schoolId, entryId);
  if (!e) return;
  for (const f of await familiesOfSections(tx, schoolId, [sectionId], date)) {
    await notify(tx, schoolId, [{ userId: f.userId, studentId: f.studentId }], {
      audience: "family",
      type: "diary.posted",
      title: `New ${TYPE_LABEL[e.type].toLowerCase()} for ${f.firstName}${e.subject ? ` · ${e.subject.name}` : ""}`,
      body: e.body.length > 120 ? `${e.body.slice(0, 117)}…` : e.body,
      link: `/family/diary?date=${date}`,
      tone: "info",
      data: { date, entryId },
    });
  }
});
