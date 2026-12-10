import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Grid3x3 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { getStructure, listStructures } from "@/server/modules/fees/setup";
import { AppError } from "@/server/core/http/errors";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { StructureEditor } from "@/components/fees/structure-editor";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Fee structure" };

export default async function StructurePage({ params, searchParams }: { params: Promise<{ classId: string }>; searchParams: Promise<{ session?: string }> }) {
  const { classId } = await params;
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.manage")) return <NoAccess what="fee structures" />;
  if (!isUuid(classId)) notFound();
  const session = ctx.sessions.find((s) => s.id === sp.session) ?? ctx.session;
  if (!session) return <EmptyState icon={Grid3x3} title="No session yet" />;
  const data = await withAdmin(async (tx) => {
    try {
      const [s, all] = await Promise.all([getStructure(tx, ctx.school.id, session.id, classId), listStructures(tx, ctx.school.id, session.id)]);
      return { s, all };
    } catch (e) {
      if (e instanceof AppError && e.status === 404) return null;
      throw e;
    }
  });
  if (!data) notFound();
  const { s, all } = data;
  const editable = ctx.perms.has("fees.manage") && (session.status !== "closed" || ctx.perms.has("session.edit_closed"));
  const back = session.id === ctx.session?.id ? "/admin/fees/structures" : `/admin/fees/structures?session=${session.id}`;

  return (
    <div>
      <Link href={back} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Fee structures
      </Link>
      <PageHeader eyebrow={`Fees · ${session.name}`} title={`${s.klass.name} fees`} description="Instalments run across the top, fee heads down the side. Late fines are added on their own from the fee settings." />
      <StructureEditor
        sessionId={session.id}
        session={{ name: s.session.name, startDate: s.session.startDate, endDate: s.session.endDate }}
        klass={{ id: s.klass.id, name: s.klass.name }}
        status={s.structure?.status ?? null}
        publishedBefore={!!s.structure?.publishedAt}
        editable={editable}
        initial={{ instalments: s.instalments.map((i) => ({ id: i.id, name: i.name, dueDate: i.dueDate })), amounts: s.amounts.map((a) => ({ instalmentId: a.instalmentId, headId: a.headId, amount: a.amount })) }}
        heads={s.heads.map((h) => ({ id: h.id, name: h.name, applies: h.applies, archived: !!h.archivedAt }))}
        paid={s.paid}
        note={s.structure?.note ?? null}
        others={all.filter((c) => c.classId !== classId).map((c) => ({ classId: c.classId, className: c.className, status: c.structure?.status ?? null }))}
      />
    </div>
  );
}
