import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { announcementDetail, audienceChoices, audienceStudents } from "@/server/modules/announcements/service";
import { getSetting } from "@/server/core/settings";
import { AppError } from "@/server/core/http/errors";
import { MobilePageTitle } from "@/components/mobile/bits";
import { AnnouncementComposer, type TeachingInfo } from "@/components/announcements/composer";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Edit notice" };

export default async function EditTeacherNotice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  const session = ctx.session;
  if (!session || !ctx.perms.moduleEnabled("announcements")) notFound();
  const data = await withTeacher(async (tx) => {
    const a = await announcementDetail(tx, ctx.school.id, id, { userId: ctx.user.id, perms: ctx.perms });
    const [choices, sms, students] = await Promise.all([
      audienceChoices(tx, { schoolId: ctx.school.id, sessionId: session.id, perms: ctx.perms }),
      getSetting(tx, ctx.school.id, "announcements.smsForUrgent"),
      a.audience.kind === "student" ? audienceStudents(tx, session.id, a.audience.ids) : Promise.resolve([]),
    ]);
    return { a, choices, sms, students };
  }).catch((e) => {
    if (e instanceof AppError && (e.code === "NOT_FOUND" || e.code === "FORBIDDEN")) notFound();
    throw e;
  });
  const { a } = data;
  if (a.status === "withdrawn" || !a.mine) redirect(`/teacher/announcements/${id}`);
  const teaching: TeachingInfo = Object.fromEntries(ctx.teaching.map((x) => [x.sectionId, { isClassTeacher: x.isClassTeacher, subjects: x.subjects.map((s) => s.name) }]));
  const t = ctx.t;
  return (
    <div>
      <Link href={`/teacher/announcements/${id}`} className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.teacher.rq.back}
      </Link>
      <MobilePageTitle title={t.teacher.nt.editTitle} subtitle={a.status === "sent" ? t.teacher.nt.editSent : t.teacher.nt.editScheduled} />
      <AnnouncementComposer
        surface="teacher"
        choices={data.choices}
        timeZone={ctx.school.timeZone}
        today={todayISO(ctx.school.timeZone)}
        sender={{ name: a.senderName, label: a.senderLabel }}
        teaching={teaching}
        existing={{ ...a, status: a.status, students: data.students }}
        smsForUrgent={data.sms}
        backHref={`/teacher/announcements/${id}`}
      />
    </div>
  );
}
