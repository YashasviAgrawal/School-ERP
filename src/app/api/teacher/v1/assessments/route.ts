import { api } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { teacherSheets } from "@/server/modules/assessments/results";
import { sheetRowView } from "@/server/modules/assessments/view";
import { todayISO } from "@/lib/dates";

/**
 * GET /api/teacher/v1/assessments — the teacher's tests and exam papers: marks to enter,
 * coming up, sheets to check, and recently submitted.
 */
export const GET = api({ surface: "teacher" }, async ({ claims }) =>
  withTeacherApi(claims!, async (tx, ctx) => {
    if (!ctx.perms.moduleEnabled("marks")) throw Errors.moduleDisabled("Marks");
    const session = await getCurrentSession(tx, ctx.schoolId);
    if (!session) return { toEnter: [], upcoming: [], toCheck: [], done: [], verifyStep: false, publishedBy: "teacher" };
    const s = await teacherSheets(tx, ctx.schoolId, session.id, ctx.perms, todayISO(ctx.timeZone));
    return { toEnter: s.toEnter.map(sheetRowView), upcoming: s.upcoming.map(sheetRowView), toCheck: s.toCheck.map(sheetRowView), done: s.done.map(sheetRowView), verifyStep: s.verifyStep, publishedBy: s.publishedBy };
  }),
);
