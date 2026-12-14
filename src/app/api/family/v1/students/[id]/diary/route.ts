import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getSetting } from "@/server/core/settings";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { dueOn, lastDiaryDay, sectionDiary, type DiaryEntry } from "@/server/modules/diary/service";
import { addDays, isISODate, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

const shape = (e: DiaryEntry) => ({
  id: e.id,
  subject: e.subject,
  type: e.type,
  body: e.body,
  date: e.date,
  dueDate: e.dueDate,
  postedBy: e.postedBy.name,
  postedAt: e.createdAt,
  editedAt: e.editedAt,
  files: e.files.map((f) => ({ name: f.name, mimeType: f.mimeType, size: f.size, url: f.url })),
  seen: !!e.seenByMe,
});

/**
 * GET /api/family/v1/students/{id}/diary?date=YYYY-MM-DD — the class diary for a day,
 * in subject order (general notes first), and homework from earlier days due that day.
 * `?session=` reads a past year's diary (read-only); without a date it opens on that year's
 * last day with entries.
 */
export const GET = api({ surface: "family" }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const asked = req.nextUrl.searchParams.get("date");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("diary")) throw Errors.moduleDisabled("Diary");
    const today = todayISO();
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), today);
    const sectionId = y?.sectionId;
    if (!y || !sectionId) {
      const date = isISODate(asked) && asked <= addDays(today, 14) ? asked : today;
      return { schoolYear: yearJson(y), date, entries: [], due: [], seenAcknowledgement: false };
    }
    // this year: from its first day to a fortnight ahead; a past year: its own days only
    const last = y.current ? addDays(today, 14) : y.asOf;
    const opening = y.current ? today : ((await lastDiaryDay(tx, schoolId, sectionId, y.startDate, last)) ?? last);
    const date = isISODate(asked) && asked >= y.startDate && asked <= last ? asked : opening;
    const [entries, due, seenOn] = await Promise.all([
      sectionDiary(tx, schoolId, sectionId, date, params.id),
      dueOn(tx, schoolId, sectionId, date, params.id),
      getSetting(tx, schoolId, "diary.seenAcknowledgement"),
    ]);
    return { schoolYear: yearJson(y), date, entries: entries.map(shape), due: due.map(shape), seenAcknowledgement: seenOn && y.current };
  });
});
