import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, CircleX, Clock3, Eye } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { requestDetail } from "@/server/modules/requests/service";
import { AppError } from "@/server/core/http/errors";
import { KindIcon, StatusBadge } from "@/components/requests/styles";
import { RequestDetails, RequestThread } from "@/components/requests/view";
import { ReplyBox, WithdrawRequest } from "@/components/requests/actions";
import { DEFAULT_TZ, fmtDateTime } from "@/lib/dates";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Request" };

const STEPS = [
  { key: "submitted", label: "Sent", icon: Clock3 },
  { key: "in_review", label: "Seen", icon: Eye },
  { key: "done", label: "Answered", icon: CircleCheck },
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
  const tz = DEFAULT_TZ;
  const open = r.status === "submitted" || r.status === "in_review";
  const step = r.status === "submitted" ? 0 : r.status === "in_review" ? 1 : 2;
  const ended = r.status === "rejected" || r.status === "withdrawn";
  const handler = `the ${r.handledBy.charAt(0).toLowerCase()}${r.handledBy.slice(1)}`;

  return (
    <div className="space-y-4 pb-4">
      <Link href="/family/requests" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Requests
      </Link>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <div className="flex items-start gap-3">
          <KindIcon kind={r.kind} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-semibold leading-tight">{r.type}</h1>
            <p className="text-xs text-muted-foreground">
              For {child.firstName} · sent {fmtDateTime(r.createdAt, tz)} by {r.raisedBy}
            </p>
          </div>
          <StatusBadge status={r.status} />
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
                  <span className={cn("text-[11px] font-medium", reached ? "text-foreground" : "text-muted-foreground")}>{i === 2 && r.status === "rejected" ? "Not approved" : i === 2 && r.status === "approved" ? "Approved" : s.label}</span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          {open ? `With ${handler}. You'll get an alert when they reply.` : r.status === "approved" && r.kind === "leave" ? `Approved. ${child.firstName}'s attendance shows Leave for these days.` : r.status === "approved" && r.kind === "profile_correction" ? "Approved. The school has updated the profile." : r.status === "withdrawn" ? "You withdrew this request." : `Handled by ${handler}.`}
        </p>
      </section>

      <section className="rounded-3xl border bg-card p-4 shadow-soft">
        <h2 className="mb-3 text-sm font-semibold">What you asked</h2>
        <RequestDetails r={r} />
      </section>

      {r.thread.length > 0 && <RequestThread r={r} mine="family" timeZone={tz} />}

      {r.can.reply && !child.readOnly && <ReplyBox who={{ kind: "family", studentId: child.id }} id={r.id} placeholder="Reply to the school" />}
      {r.can.withdraw && !child.readOnly && <WithdrawRequest studentId={child.id} id={r.id} />}
    </div>
  );
}
