import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarRange } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { access, getRegister } from "@/server/modules/attendance/service";
import { registerView } from "@/server/modules/attendance/view";
import { MarkRegister } from "@/components/attendance/mark-register";
import { isISODate, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Attendance" };

export default async function TeacherRegister({ params, searchParams }: { params: Promise<{ sectionId: string }>; searchParams: Promise<{ date?: string }> }) {
  const [{ sectionId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(sectionId)) notFound();
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("attendance") || !access(ctx.perms, sectionId).view) notFound();
  const today = todayISO(ctx.school.timeZone);
  const date = isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const register = await withTeacher((tx) =>
    getRegister(tx, { schoolId: ctx.school.id, perms: ctx.perms, timeZone: ctx.school.timeZone, canEditClosed: false }, sectionId, date),
  );
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <Link href="/teacher/attendance" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <ArrowLeft className="size-4" /> {ctx.t.attendance.title}
        </Link>
        <Link href={`/teacher/attendance/${sectionId}/month`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary">
          <CalendarRange className="size-4" /> {ctx.t.teacher.att.monthView}
        </Link>
      </div>
      <MarkRegister register={registerView(register)} surface="teacher" basePath={`/teacher/attendance/${sectionId}`} timeZone={ctx.school.timeZone} />
    </div>
  );
}
