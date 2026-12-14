import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { promotionSheet, rolloverState } from "@/server/core/academics/rollover";
import { AppError } from "@/server/core/http/errors";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/common/states";
import { PromotionSheet } from "@/components/academics/promotion-sheet";

export const metadata = { title: "Promotions" };

export default async function PromotionPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("session.rollover")) return <NoAccess what="the year-end rollover" />;
  const data = await withAdmin(async (tx) => {
    try {
      return { sheet: await promotionSheet(tx, ctx.school.id, sectionId), state: await rolloverState(tx, ctx.school.id) };
    } catch (e) {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      if (e instanceof AppError && e.code === "NO_NEXT_SESSION") return "no-next" as const;
      throw e;
    }
  });
  if (!data) notFound();
  if (data === "no-next")
    return (
      <EmptyState
        icon={Users}
        title="Create next year's session first"
        description="Promotions place students into next year's sections."
        action={<Button asChild><Link href="/admin/academics/rollover">Back to rollover</Link></Button>}
      />
    );

  const { sheet, state } = data;
  const order = state.sections.map((s) => s.id);
  const i = order.indexOf(sectionId);
  const prev = i > 0 ? state.sections[i - 1] : null;
  const next = i >= 0 && i < order.length - 1 ? state.sections[i + 1] : null;
  // Prefer the next section that still has undecided students.
  const nextPending = state.sections.slice(i + 1).find((s) => s.decided < s.total) ?? state.sections.find((s, k) => k !== i && s.decided < s.total) ?? null;
  const go = nextPending ?? next;

  return (
    <div>
      <Link href="/admin/academics/rollover" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Year-end rollover
      </Link>
      <PageHeader
        eyebrow={`${sheet.current.name} → ${sheet.next.name}`}
        title={`Promotions · ${sheet.from.label}`}
        description={
          sheet.finalClass
            ? `${sheet.from.className} is your last class: promoted students complete school and become alumni.`
            : `Promoted students move to ${sheet.nextClassName}; detained students repeat ${sheet.from.className}. Nothing changes for ${sheet.current.name} until ${sheet.next.name} is made current.`
        }
        actions={
          <div className="flex gap-1.5">
            <Button asChild variant="outline" size="icon" aria-label="Previous section" disabled={!prev}>
              {prev ? <Link href={`/admin/academics/rollover/${prev.id}`}><ChevronLeft /></Link> : <span><ChevronLeft /></span>}
            </Button>
            <Button asChild variant="outline" size="icon" aria-label="Next section" disabled={!next}>
              {next ? <Link href={`/admin/academics/rollover/${next.id}`}><ChevronRight /></Link> : <span><ChevronRight /></span>}
            </Button>
          </div>
        }
      />
      {!sheet.students.length ? (
        <EmptyState icon={Users} title={`No students in ${sheet.from.label}`} description="Nothing to decide here." compact />
      ) : (
        <PromotionSheet
          key={sectionId}
          sectionId={sectionId}
          fromLabel={sheet.from.label}
          fromClassId={sheet.from.classId}
          nextName={sheet.next.name}
          nextClassName={sheet.nextClassName}
          finalClass={sheet.finalClass}
          targets={sheet.targets.map((t) => ({ id: t.id, label: t.label, classId: t.classId }))}
          defaults={sheet.defaults}
          students={sheet.students.map((s) => ({ studentId: s.studentId, firstName: s.firstName, lastName: s.lastName, admissionNo: s.admissionNo, photoUrl: s.photoUrl, rollNumber: s.rollNumber, decision: s.decision, targetSectionId: s.targetSectionId }))}
          nextHref={go ? `/admin/academics/rollover/${go.id}` : "/admin/academics/rollover"}
          nextLabel={go ? `Next: ${go.label}` : "Back to rollover"}
        />
      )}
    </div>
  );
}
