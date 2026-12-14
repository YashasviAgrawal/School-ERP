import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BellRing, Lock } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { sectionsOverview, sectionTimetable, teacherOptions } from "@/server/modules/timetable/service";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { NavSelect } from "@/components/common/nav-select";
import { TimetableGrid } from "@/components/timetable/grid-editor";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Class timetable" };

export default async function SectionTimetable({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  if (!isUuid(sectionId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("timetable")) return <ModuleOff name="Timetable" />;
  if (!ctx.perms.has("timetable.manage")) return <NoAccess what="the timetable" />;
  const data = await withAdmin(async (tx) => {
    const t = await sectionTimetable(tx, ctx.school.id, sectionId).catch(() => null);
    if (!t) return null;
    const [teachers, overview] = await Promise.all([teacherOptions(tx, ctx.school.id), sectionsOverview(tx, ctx.school.id, t.section.sessionId)]);
    return { ...t, teachers, overview };
  });
  if (!data) notFound();
  const { section, schedule } = data;
  const readOnly = section.sessionStatus === "closed" && !ctx.perms.has("session.edit_closed");

  const groups = new Map<string, { value: string; label: string; href: string }[]>();
  for (const s of data.overview.sections) groups.set(s.className, [...(groups.get(s.className) ?? []), { value: s.id, label: `Class ${s.label}`, href: `/admin/timetable/${s.id}` }]);

  return (
    <div>
      <Link href="/admin/timetable" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All classes
      </Link>
      <PageHeader
        eyebrow={schedule ? `${schedule.name} · ${schedule.periodCount} periods` : "Timetable"}
        title={`Class ${section.label}`}
        description={
          data.classTeacher
            ? `Class teacher: ${data.classTeacher.name}${section.room ? ` · Room ${section.room}` : ""}. Tap a period to set the subject and teacher.`
            : "Tap a period to set the subject and teacher."
        }
        actions={<NavSelect label="Switch class" value={section.id} groups={[...groups.entries()].map(([label, options]) => ({ label, options }))} className="w-44" />}
      />
      {readOnly && (
        <p className="mb-4 flex items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
          <Lock className="size-4" /> This session is closed, so its timetable is read-only.
        </p>
      )}
      {!schedule ? (
        <EmptyState
          icon={BellRing}
          title="No bell schedule yet"
          description="Set the periods and timings of the school day first."
          action={
            <Button asChild>
              <Link href="/admin/timetable/bells">Set up periods</Link>
            </Button>
          }
        />
      ) : (
        <TimetableGrid
          sectionId={section.id}
          label={section.label}
          days={schedule.days}
          rows={schedule.rows}
          slots={data.slots.map((s) => ({ day: s.day, periodNo: s.periodNo, subject: s.subject, teacher: s.teacher, label: s.label }))}
          subjects={data.subjects}
          teachers={data.teachers}
          busy={data.busy}
          canEdit={!readOnly}
        />
      )}
    </div>
  );
}
