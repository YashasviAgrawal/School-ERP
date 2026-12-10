import { and, eq } from "drizzle-orm";
import { api } from "@/server/http/api";
import { withTeacherApi } from "@/server/http/scope";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { staff } from "@/server/core/people/schema";
import { teacherToday } from "@/server/modules/teacher-today";

/**
 * GET /api/teacher/v1/me/today — today's periods in time order and what still needs the
 * teacher (registers not taken, lessons with nothing in the diary yet).
 */
export const GET = api({ surface: "teacher" }, async ({ claims }) =>
  withTeacherApi(claims!, async (tx, ctx) => {
    const session = await getCurrentSession(tx, ctx.schoolId);
    const [member] = await tx.select({ id: staff.id }).from(staff).where(and(eq(staff.schoolId, ctx.schoolId), eq(staff.userId, ctx.userId)));
    const t = await teacherToday(tx, {
      schoolId: ctx.schoolId,
      timeZone: ctx.timeZone,
      session,
      staffId: member?.id ?? null,
      perms: ctx.perms,
      classTeacherOf: [...ctx.perms.assignments.classTeacherOf],
    });
    return {
      date: t.date,
      day: { kind: t.day.kind, title: "title" in t.day ? (t.day.title ?? null) : null },
      periods: t.periods.map((p) => ({
        periodNo: p.periodNo,
        start: p.start,
        end: p.end,
        section: p.section,
        subject: p.subject,
        label: p.label,
      })),
      pending: t.pending,
    };
  }),
);
