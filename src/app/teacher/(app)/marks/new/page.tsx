import Link from "next/link";
import { ArrowLeft, PenLine } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { testChoices } from "@/server/modules/assessments/results";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { TestFormPage } from "@/components/marks/test-form";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "New test" };

export default async function NewTest({ searchParams }: { searchParams: Promise<{ section?: string; subject?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const session = ctx.session;
  const choices = session && ctx.perms.moduleEnabled("tests") ? await withTeacher((tx) => testChoices(tx, ctx.school.id, session.id, ctx.perms)) : [];
  return (
    <div>
      <Link href="/teacher/marks" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Marks
      </Link>
      <MobilePageTitle title="New class test" subtitle="It goes on the class calendar, and parents see the date and syllabus." />
      {!choices.length ? (
        <EmptyState icon={PenLine} title="No classes to set a test for" description="You aren't assigned a subject in any class this session." />
      ) : (
        <div className="rounded-2xl border bg-card p-4 shadow-soft">
          <TestFormPage choices={choices} today={todayISO(ctx.school.timeZone)} defaults={{ sectionId: sp.section, subjectId: sp.subject }} />
        </div>
      )}
    </div>
  );
}
