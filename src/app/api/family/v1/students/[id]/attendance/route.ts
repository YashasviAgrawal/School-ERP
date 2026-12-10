import { api } from "@/server/http/api";
import { withStudentApi } from "@/server/http/scope";
import { Errors } from "@/server/core/http/errors";
import { loadEnabledModules } from "@/server/core/rbac/engine";
import { getSettings } from "@/server/core/settings";
import { attendanceTotals, studentMonth } from "@/server/modules/attendance/service";
import { yearFor, yearJson } from "@/server/core/academics/years";
import { isMonth, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

/**
 * GET /api/family/v1/students/{id}/attendance?month=YYYY-MM — every day of the month, plus the
 * month's and the year's totals. `?session=` opens a past year (on its last month by default).
 */
export const GET = api({ surface: "family" }, async ({ claims, params, req }) => {
  if (!isUuid(params.id)) throw Errors.notFound("Student");
  const asked = req.nextUrl.searchParams.get("month");
  return withStudentApi(claims!, params.id, async (tx, schoolId) => {
    if (!(await loadEnabledModules(tx, schoolId)).has("attendance")) throw Errors.moduleDisabled("Attendance");
    const y = await yearFor(tx, schoolId, params.id, req.nextUrl.searchParams.get("session"), todayISO());
    // the year is seen from its last day: nothing after it counts
    const today = y?.asOf ?? todayISO();
    const month = isMonth(asked) ? asked : today.slice(0, 7);
    const m = await studentMonth(tx, schoolId, params.id, month, today);
    const year = m.sessionId ? (await attendanceTotals(tx, schoolId, { sessionId: m.sessionId, studentIds: [params.id] })).get(params.id) ?? null : null;
    const below = (await getSettings(tx, schoolId))["attendance.defaulterBelow"];
    return {
      schoolYear: yearJson(y),
      month,
      days: m.days.map((d) => ({ date: d.date, kind: d.kind, title: d.title ?? null, status: d.status, approvedLeave: !!d.approvedLeave, future: d.future })),
      monthTotals: { ...m.counts, percent: m.percent },
      year: year ? { present: year.present, absent: year.absent, late: year.late, leave: year.leave, days: year.days, percent: year.percent } : null,
      requiredPercent: below,
    };
  });
});
