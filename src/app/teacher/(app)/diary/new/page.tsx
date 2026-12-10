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
  const t = ctx.t;
  return (
    <div>
      <Link href="/teacher/diary" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.diary.title}
      </Link>
      <MobilePageTitle title={t.teacher.dy.postTitle} subtitle={t.teacher.dy.postSubtitle} />
      {!ctx.perms.moduleEnabled("diary") || !sections.length ? (
        <EmptyState icon={NotebookPen} title={t.teacher.dy.nothingTo} description={t.teacher.dy.nothingToHint} />
      ) : (
        <DiaryForm sections={sections} today={todayISO(ctx.school.timeZone)} preset={{ sectionId: sp.section, subjectId: sp.subject }} />
      )}
    </div>
  );
}
