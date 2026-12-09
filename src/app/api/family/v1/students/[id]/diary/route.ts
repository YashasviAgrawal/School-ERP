import { and, eq } from "drizzle-orm";
import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getSetting } from "@/server/core/settings";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { enrollments } from "@/server/core/academics/schema";
import { dueOn, sectionDiary, type DiaryEntry } from "@/server/modules/diary/service";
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
 */
export const GET = api({ surface: "family" }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const today = todayISO();
  const asked = req.nextUrl.searchParams.get("date");
  const date = isISODate(asked) && asked <= addDays(today, 14) ? asked : today;
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("diary")) throw Errors.moduleDisabled("Diary");
    const session = await getCurrentSession(tx, schoolId);
    const [enr] = session
      ? await tx
          .select({ sectionId: enrollments.sectionId })
          .from(enrollments)
          .where(and(eq(enrollments.sessionId, session.id), eq(enrollments.studentId, params.id), eq(enrollments.status, "active")))
      : [];
    if (!enr) return { date, entries: [], due: [], seenAcknowledgement: false };
    const [entries, due, seenOn] = await Promise.all([
      sectionDiary(tx, schoolId, enr.sectionId, date, params.id),
      dueOn(tx, schoolId, enr.sectionId, date, params.id),
      getSetting(tx, schoolId, "diary.seenAcknowledgement"),
    ]);
    return { date, entries: entries.map(shape), due: due.map(shape), seenAcknowledgement: seenOn };
  });
});
