import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { getEntry } from "@/server/modules/diary/service";
import { postableSections } from "@/server/modules/diary/postable";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { DiaryForm } from "@/components/diary/entry-form";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Edit diary entry" };

export default async function EditDiaryEntry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("diary")) notFound();
  const entry = await withTeacher((tx) => getEntry(tx, ctx.school.id, id));
  if (!entry) notFound();
  const sections = postableSections(ctx.teaching).filter((s) => s.sectionId === entry.sectionId);
  const mine = entry.postedBy.id === ctx.user.id;
  return (
    <div>
      <Link href="/teacher/diary" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Diary
      </Link>
      <MobilePageTitle title="Edit diary entry" subtitle={`Class ${entry.sectionLabel}${entry.seen ? ` · seen by ${entry.seen} famil${entry.seen === 1 ? "y" : "ies"}` : ""}`} />
      {!mine || !sections.length ? (
        <EmptyState icon={Lock} title="You can't edit this entry" description={`It was posted by ${entry.postedBy.name}. Only they can change it.`} />
      ) : (
        <DiaryForm
          sections={sections}
          today={todayISO(ctx.school.timeZone)}
          existing={{ id: entry.id, sectionId: entry.sectionId, subjectId: entry.subject?.id ?? null, date: entry.date, type: entry.type, body: entry.body, dueDate: entry.dueDate, files: entry.files }}
        />
      )}
    </div>
  );
}
