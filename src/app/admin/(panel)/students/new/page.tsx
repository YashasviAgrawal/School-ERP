import Link from "next/link";
import { ArrowLeft, CalendarRange } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { sectionOptions, suggestAdmissionNo } from "@/server/core/people/students";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { AdmitForm } from "@/components/people/admit-form";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "Admit a student" };

export default async function AdmitPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.manage")) return <NoAccess what="admit students" back="/admin/students" />;
  // New admissions go into the year being viewed, unless that year is closed.
  const session = ctx.session?.status === "closed" ? ctx.currentSession : ctx.session;
  if (!session)
    return (
      <EmptyState
        icon={CalendarRange}
        title="Create the school year first"
        description="Students are placed in a class of an academic session."
        action={
          <Button asChild>
            <Link href="/admin/academics/sessions">Set up sessions</Link>
          </Button>
        }
      />
    );
  const { sections, suggested } = await withAdmin(async (tx) => ({
    sections: await sectionOptions(tx, ctx.school.id, session.id),
    suggested: await suggestAdmissionNo(tx, ctx.school.id),
  }));
  return (
    <div>
      <Link href="/admin/students" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <PageHeader title="Admit a student" description="Only the name is required. Parents get their app login as soon as you save." />
      <AdmitForm sections={sections} suggestedAdmissionNo={suggested} today={todayISO(ctx.school.timeZone)} sessionName={session.name} />
    </div>
  );
}
