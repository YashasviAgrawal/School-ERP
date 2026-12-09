import Link from "next/link";
import { ArrowLeft, Megaphone } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { audienceChoices, canAnnounce } from "@/server/modules/announcements/service";
import { getSetting } from "@/server/core/settings";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { AnnouncementComposer, type TeachingInfo } from "@/components/announcements/composer";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "New notice" };

export default async function NewTeacherNotice({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const session = ctx.session;
  const t = ctx.t;
  const N = t.teacher.nt;
  const back = (
    <Link href="/teacher/announcements?tab=sent" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <ArrowLeft className="size-4" /> {t.notices.title}
    </Link>
  );
  if (!session || !canAnnounce(ctx.perms))
    return (
      <div>
        {back}
        <MobilePageTitle title={N.newNotice} />
        <EmptyState icon={Megaphone} title={N.nothingTo} description={N.nothingToHint} />
      </div>
    );
  const [choices, sms] = await withTeacher((tx) =>
    Promise.all([audienceChoices(tx, { schoolId: ctx.school.id, sessionId: session.id, perms: ctx.perms }), getSetting(tx, ctx.school.id, "announcements.smsForUrgent")]),
  );
  const teaching: TeachingInfo = Object.fromEntries(ctx.teaching.map((x) => [x.sectionId, { isClassTeacher: x.isClassTeacher, subjects: x.subjects.map((s) => s.name) }]));
  const preset = isUuid(sp.section) ? { kind: "section" as const, ids: [sp.section] } : undefined;
  return (
    <div>
      {back}
      <MobilePageTitle title={N.newNotice} subtitle={N.newSubtitle} />
      <AnnouncementComposer
        surface="teacher"
        choices={choices}
        timeZone={ctx.school.timeZone}
        today={todayISO(ctx.school.timeZone)}
        sender={{ name: ctx.user.name, label: "Teacher" }}
        teaching={teaching}
        preset={preset}
        smsForUrgent={sms}
        backHref="/teacher/announcements?tab=sent"
      />
    </div>
  );
}
