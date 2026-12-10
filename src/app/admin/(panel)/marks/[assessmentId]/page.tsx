import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { actorFrom } from "@/server/modules/assessments/common";
import { marksSheet } from "@/server/modules/assessments/marks";
import { AppError } from "@/server/core/http/errors";
import { PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { MarksEntry } from "@/components/marks/marks-entry";
import { fmtDate, todayISO } from "@/lib/dates";
import { clock12 } from "@/lib/timetable";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Marks" };

export default async function AdminMarksSheet({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  if (!isUuid(assessmentId)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("marks")) return <ModuleOff name="Marks" />;
  const today = todayISO(ctx.school.timeZone);
  const sheet = await withAdmin((tx) =>
    marksSheet(tx, actorFrom(ctx, "admin"), assessmentId, today).catch((e) => {
      if (e instanceof AppError && e.code === "FORBIDDEN") return "forbidden" as const;
      return null;
    }),
  );
  if (sheet === "forbidden") return <NoAccess what="these marks" />;
  if (!sheet) notFound();
  const a = sheet.assessment;
  const back = a.examId ? { href: `/admin/exams/${a.examId}/marks`, label: `${a.exam?.name} marks` } : { href: "/admin/tests", label: "Class tests" };

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={back.href} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {back.label}
      </Link>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: a.subject.color }} />
            Class {a.sectionLabel} · {a.subject.name}
          </span>
        }
        title={a.title}
        description={`${fmtDate(a.date, "weekday")}${a.startTime ? `, ${clock12(a.startTime)}` : ""}${sheet.people.createdBy ? ` · set by ${sheet.people.createdBy}` : ""}${a.syllabus ? ` · ${a.syllabus}` : ""}`}
      />
      <MarksEntry sheet={sheet} surface="admin" />
    </div>
  );
}
