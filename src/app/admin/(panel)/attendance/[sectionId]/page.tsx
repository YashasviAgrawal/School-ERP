import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarRange } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { access, getRegister } from "@/server/modules/attendance/service";
import { registerView } from "@/server/modules/attendance/view";
import { MarkRegister } from "@/components/attendance/mark-register";
import { Button } from "@/components/ui/button";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { isISODate, todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Class register" };

export default async function AdminRegister({ params, searchParams }: { params: Promise<{ sectionId: string }>; searchParams: Promise<{ date?: string }> }) {
  const [{ sectionId }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(sectionId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("attendance")) return <ModuleOff name="Attendance" />;
  if (!access(ctx.perms, sectionId).view) return <NoAccess what="this class's attendance" />;
  const today = todayISO(ctx.school.timeZone);
  const date = isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const register = await withAdmin((tx) =>
    getRegister(tx, { schoolId: ctx.school.id, perms: ctx.perms, timeZone: ctx.school.timeZone, canEditClosed: ctx.perms.has("session.edit_closed") }, sectionId, date),
  ).catch((e) => {
    if (e?.status === 404 || e?.code === "NOT_FOUND") notFound();
    throw e;
  });
  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex items-center justify-between">
        <Link href={`/admin/attendance?date=${date}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> All classes
        </Link>
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/reports/attendance?section=${sectionId}&month=${date.slice(0, 7)}`}>
            <CalendarRange /> Month register
          </Link>
        </Button>
      </div>
      <MarkRegister register={registerView(register)} surface="admin" basePath={`/admin/attendance/${sectionId}`} timeZone={ctx.school.timeZone} />
    </div>
  );
}
