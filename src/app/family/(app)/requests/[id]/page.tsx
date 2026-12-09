import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, CircleX, Clock3, Eye } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { requestDetail } from "@/server/modules/requests/service";
import { AppError } from "@/server/core/http/errors";
import { KindIcon, StatusBadge } from "@/components/requests/styles";
import { RequestDetails, RequestThread } from "@/components/requests/view";
import { ReplyBox, WithdrawRequest } from "@/components/requests/actions";
import { DEFAULT_TZ } from "@/lib/dates";
import { typeText } from "@/lib/i18n";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Request" };

const STEPS = [
  { key: "submitted", label: "sent", icon: Clock3 },
  { key: "in_review", label: "seen", icon: Eye },
  { key: "done", label: "answered", icon: CircleCheck },
] as const;

export default async function FamilyRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getFamilyContext();
  // a notification may open a request about a brother or sister
  let found: { r: Awaited<ReturnType<typeof requestDetail>>; child: (typeof ctx.children)[number] } | null = null;
  for (const c of [ctx.child, ...ctx.children.filter((x) => x.id !== ctx.child.id)]) {
    if (!c.modules.includes("requests")) continue;
    const r = await withChild(c.id, (tx) => requestDetail(tx, c.schoolId, id, { kind: "family", studentId: c.id })).catch((e) => {
      if (e instanceof AppError && e.code === "NOT_FOUND") return null;
      throw e;
    });
    if (r) {
      found = { r, child: c };
      break;
    }
  }
  if (!found) notFound();
  const { r, child } = found;
  const t = ctx.t;
  const tz = DEFAULT_TZ;
  const open = r.status === "submitted" || r.status === "in_review";
  const step = r.status === "submitted" ? 0 : r.status === "in_review" ? 1 : 2;
  const ended = r.status === "rejected" || r.status === "withdrawn";
  // "Class teacher" / "School office": in English, "the class teacher"; in Hindi as the role reads
  const handler = t.lang === "hi" ? r.handledBy.replace("School office", "स्कूल कार्यालय").replace("Class teacher", "कक्षा अध्यापक") : `the ${r.handledBy.charAt(0).toLowerCase()}${r.handledBy.slice(1)}`;

  return (
    <div className="space-y-4 pb-4">
      <Link href="/family/requests" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.requests.title}
      </Link>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <div className="flex items-start gap-3">
          <KindIcon kind={r.kind} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-semibold leading-tight">{typeText(t, r.type)}</h1>
            <p className="text-xs text-muted-foreground">
              {t.requests.sentBy(child.firstName, t.dateTime(r.createdAt, tz), r.raisedBy)}
            </p>
          </div>
          <StatusBadge status={r.status} t={t} />
        </div>

        {r.status !== "withdrawn" && (
          <ol className="mt-4 grid grid-cols-3 gap-1">
            {STEPS.map((s, i) => {
              const reached = i <= step;
              const Icon = i === 2 && r.status === "rejected" ? CircleX : s.icon;
              return (
                <li key={s.key} className="flex flex-col items-center gap-1 text-center">
                  <span className={cn("flex size-8 items-center justify-center rounded-full", reached ? (i === 2 && ended ? "bg-danger text-white" : "bg-primary text-primary-foreground") : "bg-muted text-muted-foreground")}>
                    <Icon className="size-4" />
                  </span>
                  <span className={cn("text-[11px] font-medium", reached ? "text-foreground" : "text-muted-foreground")}>{i === 2 && r.status === "rejected" ? t.requests.steps.notApproved : i === 2 && r.status === "approved" ? t.requests.steps.approved : t.requests.steps[s.label]}</span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          {open ? t.requests.withHandler(handler) : r.status === "approved" && r.kind === "leave" ? t.requests.leaveApproved(child.firstName) : r.status === "approved" && r.kind === "profile_correction" ? t.requests.profileApproved : r.status === "withdrawn" ? t.requests.youWithdrew : t.requests.handledBy(handler)}
        </p>
      </section>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <h2 className="mb-3 text-sm font-semibold">{t.requests.whatYouAsked}</h2>
        <RequestDetails r={r} t={t} />
      </section>

      {r.thread.length > 0 && <RequestThread r={r} mine="family" timeZone={tz} t={t} />}

      {r.can.reply && !child.readOnly && <ReplyBox who={{ kind: "family", studentId: child.id }} id={r.id} placeholder={t.requests.replyPlaceholder} />}
      {r.can.withdraw && !child.readOnly && <WithdrawRequest studentId={child.id} id={r.id} />}
    </div>
  );
}
