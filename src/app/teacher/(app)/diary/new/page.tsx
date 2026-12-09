import Link from "next/link";
import { ArrowLeft, NotebookPen } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { postableSections } from "@/server/modules/diary/postable";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { DiaryForm } from "@/components/diary/entry-form";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "Post to the diary" };

export default async function NewDiaryEntry({ searchParams }: { searchParams: Promise<{ section?: string; subject?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const sections = postableSections(ctx.teaching);
  return (
    <div>
      <Link href="/teacher/diary" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Diary
      </Link>
      <MobilePageTitle title="Post to the diary" subtitle="Parents see it in the app and in the evening digest." />
      {!ctx.perms.moduleEnabled("diary") || !sections.length ? (
        <EmptyState icon={NotebookPen} title="Nothing to post to" description="You aren't assigned to a class or subject this session." />
      ) : (
        <DiaryForm sections={sections} today={todayISO(ctx.school.timeZone)} preset={{ sectionId: sp.section, subjectId: sp.subject }} />
      )}
    </div>
  );
}
