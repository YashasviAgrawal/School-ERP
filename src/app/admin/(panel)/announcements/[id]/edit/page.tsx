import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { announcementDetail, audienceChoices, audienceStudents, canAnnounce } from "@/server/modules/announcements/service";
import { getSetting } from "@/server/core/settings";
import { AppError } from "@/server/core/http/errors";
import { PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { AnnouncementComposer } from "@/components/announcements/composer";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Edit notice" };

export default async function EditAnnouncement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("announcements")) return <ModuleOff name="Announcements" />;
  if (!canAnnounce(ctx.perms)) return <NoAccess what="announcements" />;
  const session = ctx.currentSession ?? ctx.session;
  if (!session) notFound();
  const data = await withAdmin(async (tx) => {
    const a = await announcementDetail(tx, ctx.school.id, id, { userId: ctx.user.id, perms: ctx.perms });
    const [choices, sms, students] = await Promise.all([
      audienceChoices(tx, { schoolId: ctx.school.id, sessionId: session.id, perms: ctx.perms }),
      getSetting(tx, ctx.school.id, "announcements.smsForUrgent"),
      a.audience.kind === "student" ? audienceStudents(tx, session.id, a.audience.ids) : Promise.resolve([]),
    ]);
    return { a, choices, sms, students };
  }).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const { a } = data;
  if (a.status === "withdrawn") redirect(`/admin/announcements/${id}`);

  return (
    <div>
      <Link href={`/admin/announcements/${id}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to the notice
      </Link>
      <PageHeader title="Edit notice" description={a.status === "sent" ? "Fix a mistake in the wording or the attachment." : "Change anything before it goes out."} />
      <AnnouncementComposer
        surface="admin"
        choices={data.choices}
        timeZone={ctx.school.timeZone}
        today={todayISO(ctx.school.timeZone)}
        sender={{ name: a.senderName, label: a.senderLabel }}
        existing={{ ...a, status: a.status, students: data.students }}
        smsForUrgent={data.sms}
        backHref={`/admin/announcements/${id}`}
      />
    </div>
  );
}
