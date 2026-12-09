import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Phone } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { requestDetail } from "@/server/modules/requests/service";
import { AppError } from "@/server/core/http/errors";
import { Avatar } from "@/components/ui/misc";
import { StatusBadge } from "@/components/requests/styles";
import { RequestDetails, RequestThread } from "@/components/requests/view";
import { HandlerPanel } from "@/components/requests/actions";
import { typeText } from "@/lib/i18n";
import { isUuid, prettyMobile } from "@/lib/utils";

export const metadata = { title: "Request" };

export default async function TeacherRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("requests")) notFound();
  const tz = ctx.school.timeZone;
  const r = await withTeacher((tx) => requestDetail(tx, ctx.school.id, id, { kind: "school", perms: ctx.perms })).catch((e) => {
    if (e instanceof AppError && (e.code === "NOT_FOUND" || e.code === "FORBIDDEN")) notFound();
    throw e;
  });
  const open = r.status === "submitted" || r.status === "in_review";
  const t = ctx.t;
  const R = t.teacher.rq;
  const relation = r.relation ? (t.relation[r.relation.toLowerCase() as "father"] ?? r.relation) : null;
  return (
    <div className="space-y-4 pb-4">
      <Link href="/teacher/requests" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.nav.requests}
      </Link>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <div className="flex items-center gap-3">
          <Avatar name={r.student.name} src={r.student.photo} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold leading-tight">{r.student.name}</p>
            <p className="text-sm text-muted-foreground">{r.student.label ? t.common.classLabel(r.student.label) : R.noClass} · {R.adm(r.admissionNo)}</p>
          </div>
          <StatusBadge status={r.status} t={t} />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <h1 className="text-[17px] font-semibold">{typeText(t, r.type)}</h1>
          <span className="text-xs text-muted-foreground">{t.dateTime(r.createdAt, tz)}</span>
        </div>
        <p className="mb-3 text-sm text-muted-foreground">{R.from(r.raisedBy, relation)}</p>
        <RequestDetails r={r} t={t} />
        {r.raisedMobile && (
          <a href={`tel:+91${r.raisedMobile}`} className="mt-3 flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium text-primary transition active:scale-[0.99]">
            <Phone className="size-4" /> {R.call(prettyMobile(r.raisedMobile))}
          </a>
        )}
      </section>

      {r.thread.length > 0 && <RequestThread r={r} mine="school" timeZone={tz} t={t} />}

      {open && <HandlerPanel surface="teacher" id={r.id} kind={r.kind} can={r.can} changes={r.details.changes?.map((c) => ({ field: c.field, to: c.to }))} childName={r.student.name.split(" ")[0]} />}
    </div>
  );
}
