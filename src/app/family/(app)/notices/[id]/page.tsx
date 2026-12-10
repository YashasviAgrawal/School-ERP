import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getParentContext, withChild } from "@/server/context/family";
import { inbox, type InboxNotice } from "@/server/modules/announcements/service";
import { NoticeBody } from "@/components/announcements/notice-card";
import { AcknowledgeButton, MarkRead } from "@/components/announcements/notice-actions";
import { isUuid } from "@/lib/utils";
import { DEFAULT_TZ } from "@/lib/dates";

export const metadata = { title: "Notice" };

export default async function FamilyNotice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getParentContext();
  // The notice may be about a brother or sister: look on the chosen child first.
  let found: { n: InboxNotice; child: (typeof ctx.children)[number] } | null = null;
  for (const c of [ctx.child, ...ctx.children.filter((x) => x.id !== ctx.child.id)]) {
    if (!c.modules.includes("announcements")) continue;
    const [n] = await withChild(c.id, (tx) => inbox(tx, c.schoolId, { userId: ctx.user.id, role: "family", studentId: c.id }, { id, limit: 1 }));
    if (n) {
      found = { n, child: c };
      break;
    }
  }
  if (!found) notFound();
  const { n, child } = found;
  const others = ctx.children.length > 1;
  return (
    <div className="space-y-4">
      <Link href="/family/notices" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {ctx.t.notices.title}
      </Link>
      {!n.read && <MarkRead studentId={child.id} id={n.id} />}
      {others && <p className="px-1 text-xs font-medium text-muted-foreground">{ctx.t.notices.about(child.firstName, child.school.shortName ?? child.school.name)}</p>}
      <NoticeBody
        n={n}
        t={ctx.t}
        footer={n.needsAck && !child.readOnly ? <AcknowledgeButton studentId={child.id} id={n.id} acknowledgedAt={n.acknowledgedAt} timeZone={DEFAULT_TZ} childName={others ? child.firstName : ""} /> : undefined}
      />
    </div>
  );
}
