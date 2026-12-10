import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { ArrowLeft, BellRing } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listSchedules } from "@/server/modules/timetable/service";
import { classes } from "@/server/core/academics/schema";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { BellSchedules } from "@/components/timetable/bell-editor";

export const metadata = { title: "Bell schedule" };

export default async function BellsPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("timetable")) return <ModuleOff name="Timetable" />;
  if (!ctx.perms.has("timetable.manage")) return <NoAccess what="the timetable" />;
  const session = ctx.session;
  if (!session) return <EmptyState icon={BellRing} title="No session yet" description="Create an academic session first." />;
  const data = await withAdmin(async (tx) => ({
    schedules: await listSchedules(tx, ctx.school.id, session.id),
    classes: await tx.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.schoolId, ctx.school.id)).orderBy(asc(classes.displayOrder)),
  }));
  return (
    <div>
      <Link href="/admin/timetable" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Timetable
      </Link>
      <PageHeader
        eyebrow={`Session ${session.name}`}
        title="Bell schedule"
        description="The periods, breaks and timings of a school day. Junior and senior wings can keep different timings; teachers are still never double-booked across them."
      />
      <BellSchedules sessionId={session.id} schedules={data.schedules} classes={data.classes} readOnly={ctx.readOnly} />
    </div>
  );
}
