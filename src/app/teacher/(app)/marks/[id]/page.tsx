import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Pencil } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { actorFrom } from "@/server/modules/assessments/common";
import { marksSheet } from "@/server/modules/assessments/marks";
import { AppError } from "@/server/core/http/errors";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { MarksEntry } from "@/components/marks/marks-entry";
import { todayISO } from "@/lib/dates";
import { clock12 } from "@/lib/timetable";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Marks" };

export default async function TeacherMarksSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const today = todayISO(ctx.school.timeZone);
  const sheet = await withTeacher((tx) =>
    marksSheet(tx, actorFrom(ctx, "teacher"), id, today).catch((e) => {
      if (e instanceof AppError && e.code === "FORBIDDEN") return "forbidden" as const;
      return null;
    }),
  );
  if (sheet === "forbidden")
    return (
      <div>
        <MobilePageTitle title={t.teacher.more.marks} />
        <EmptyState icon={Lock} title={t.teacher.mk.notYours} description={t.teacher.mk.notYoursHint} />
      </div>
    );
  if (!sheet) notFound();
  const a = sheet.assessment;
  const canEditTest = a.kind === "test" && a.status === "open" && ctx.perms.moduleEnabled("tests") && ctx.perms.can("tests.create", { sectionId: a.sectionId, subjectId: a.subjectId });

  return (
    <div>
      <Link href="/teacher/marks" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.teacher.more.marks}
      </Link>
      <div className="mb-4 flex items-start gap-3">
        <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: a.subject.color }} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            {t.common.classLabel(a.sectionLabel)} · {a.subject.name}
          </p>
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight">{a.kind === "test" ? a.title : (a.exam?.name ?? a.title)}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t.date(a.date, "weekday")}
            {a.startTime ? `, ${clock12(a.startTime)}` : ""}
          </p>
          {a.syllabus && <p className="mt-1 text-sm text-muted-foreground">{a.syllabus}</p>}
        </div>
        {canEditTest && (
          <Button asChild variant="outline" size="icon-sm" aria-label={t.teacher.mk.editTest}>
            <Link href={`/teacher/marks/${a.id}/edit`}>
              <Pencil />
            </Link>
          </Button>
        )}
      </div>
      <MarksEntry sheet={sheet} surface="teacher" />
    </div>
  );
}
