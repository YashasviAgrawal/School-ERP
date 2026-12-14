import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getScale } from "@/server/modules/assessments/common";
import { getSettings } from "@/server/core/settings";
import { PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { GradingEditor } from "@/components/marks/grading-editor";
import { DEFAULT_SCALES, TEMPLATE_LABEL } from "@/lib/grades";

export const metadata = { title: "Grading scale" };

export default async function GradingPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("marks")) return <ModuleOff name="Marks" />;
  if (!ctx.perms.has("marks.publish") && !ctx.perms.has("exams.manage")) return <NoAccess what="the grading scale" />;
  const [scale, settings] = await withAdmin((tx) => Promise.all([getScale(tx, ctx.school.id), getSettings(tx, ctx.school.id)]));
  const template = settings["marks.reportCardTemplate"];

  return (
    <div className="max-w-5xl">
      <Link href="/admin/marks" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Marks & results
      </Link>
      <PageHeader
        eyebrow={`Report card format: ${TEMPLATE_LABEL[template]}`}
        title="Grading scale"
        description="The grade a percentage earns, on results and report cards. One scale for the whole school. The report card format is set in Settings."
      />
      <GradingEditor name={scale.name} bands={scale.bands} custom={scale.custom} defaultName={DEFAULT_SCALES[template].name} canEdit={ctx.perms.has("marks.publish")} />
    </div>
  );
}
