import Link from "next/link";
import { ArrowLeft, CalendarRange } from "lucide-react";
import { getAdminContext } from "@/server/context/admin";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { ImportWizard } from "@/components/people/import-wizard";

export const metadata = { title: "Import students" };

export default async function ImportStudentsPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.import") || !ctx.perms.has("students.manage")) return <NoAccess what="import students" back="/admin/students" />;
  const open = ctx.sessions.filter((s) => s.status !== "closed").sort((a, b) => a.startDate.localeCompare(b.startDate));
  const preferred = ctx.session && ctx.session.status !== "closed" ? ctx.session : (ctx.currentSession ?? open[0] ?? null);
  return (
    <div>
      <Link href="/admin/students" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <PageHeader title="Import students from Excel" description="Bring in a whole class — or the whole school — at once. Parents get their app logins in the same step." />
      {preferred ? (
        <ImportWizard
          kind="students"
          sessions={open.map((s) => ({ id: s.id, name: s.name, status: s.status }))}
          defaultSessionId={preferred.id}
          templateHref="/admin/students/import/template"
          doneHref="/admin/students"
        />
      ) : (
        <EmptyState
          icon={CalendarRange}
          title="Create the school year first"
          description="Students are imported into the classes and sections of an academic session."
          action={
            <Button asChild>
              <Link href="/admin/academics/sessions">Set up sessions</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
