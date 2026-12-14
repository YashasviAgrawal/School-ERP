import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { assessments } from "@/server/modules/assessments/schema";
import { sectionInfo } from "@/server/modules/assessments/common";
import { subjects } from "@/server/core/academics/schema";
import { testChoices } from "@/server/modules/assessments/results";
import { MobilePageTitle } from "@/components/mobile/bits";
import { DeleteTestButton, TestFormPage } from "@/components/marks/test-form";
import { todayISO } from "@/lib/dates";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Edit test" };

export default async function EditTest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  const session = ctx.session;
  if (!session) notFound();
  const data = await withTeacher(async (tx) => {
    const [a] = await tx.select().from(assessments).where(and(eq(assessments.schoolId, ctx.school.id), eq(assessments.id, id)));
    if (!a || a.kind !== "test") return null;
    const [[subject], section, choices] = await Promise.all([
      tx.select({ name: subjects.name, color: subjects.color }).from(subjects).where(eq(subjects.id, a.subjectId)),
      sectionInfo(tx, ctx.school.id, a.sectionId),
      testChoices(tx, ctx.school.id, session.id, ctx.perms),
    ]);
    return { a, subject, section, choices };
  });
  if (!data) notFound();
  const { a } = data;
  const t = ctx.t;
  if (a.status !== "open" || !ctx.perms.can("tests.create", { sectionId: a.sectionId, subjectId: a.subjectId })) redirect(`/teacher/marks/${a.id}`);
  return (
    <div>
      <Link href={`/teacher/marks/${a.id}`} className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.teacher.mk.backToMarks}
      </Link>
      <MobilePageTitle title={t.teacher.mk.editTitle(a.title)} subtitle={`${t.common.classLabel(data.section.label)} · ${data.subject?.name ?? ""}`} />
      <div className="rounded-2xl border bg-card p-4 shadow-soft">
        <TestFormPage
          choices={data.choices}
          today={todayISO(ctx.school.timeZone)}
          test={{
            id: a.id,
            sectionId: a.sectionId,
            subjectId: a.subjectId,
            title: a.title,
            date: a.date,
            maxMarks: a.maxMarks,
            passingMarks: a.passingMarks,
            syllabus: a.syllabus,
            sectionLabel: data.section.label,
            subject: data.subject?.name ?? "",
            color: data.subject?.color ?? "#64748b",
          }}
        />
      </div>
      <div className="mt-4">
        <DeleteTestButton id={a.id} title={a.title} surface="teacher" afterDelete="/teacher/marks" />
      </div>
    </div>
  );
}
