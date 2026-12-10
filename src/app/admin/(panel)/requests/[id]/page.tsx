import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Phone, UserRound } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { requestDetail } from "@/server/modules/requests/service";
import { AppError } from "@/server/core/http/errors";
import { Avatar } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { KindIcon, StatusBadge } from "@/components/requests/styles";
import { RequestDetails, RequestThread } from "@/components/requests/view";
import { HandlerPanel } from "@/components/requests/actions";
import { fmtDateTime } from "@/lib/dates";
import { isUuid, prettyMobile } from "@/lib/utils";

export const metadata = { title: "Request" };

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("requests")) return <ModuleOff name="Parent requests" />;
  if (!ctx.perms.has("requests.act")) return <NoAccess what="parent requests" back="/admin/requests" />;
  const tz = ctx.school.timeZone;
  const r = await withAdmin((tx) => requestDetail(tx, ctx.school.id, id, { kind: "school", perms: ctx.perms })).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    if (e instanceof AppError && e.code === "FORBIDDEN") return null;
    throw e;
  });
  if (!r) return <NoAccess what="this request" back="/admin/requests" />;
  const open = r.status === "submitted" || r.status === "in_review";

  return (
    <div>
      <Link href="/admin/requests" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Parent requests
      </Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <section className="rounded-2xl border bg-card p-5 shadow-soft">
            <div className="flex items-start gap-3">
              <KindIcon kind={r.kind} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-semibold tracking-tight">{r.type}</h1>
                  <StatusBadge status={r.status} />
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  for {r.student.name} · raised {fmtDateTime(r.createdAt, tz)} by {r.raisedBy}
                  {r.relation ? ` (${r.relation.toLowerCase()})` : ""}
                </p>
              </div>
            </div>
            <div className="mt-4">
              <RequestDetails r={r} />
            </div>
          </section>

          {(r.thread.length > 0 || r.can.reply) && (
            <section className="rounded-2xl border bg-card p-5 shadow-soft">
              <h2 className="mb-4 text-sm font-semibold">Conversation</h2>
              {r.thread.length ? <RequestThread r={r} mine="school" timeZone={tz} /> : <p className="text-sm text-muted-foreground">No replies yet. Ask the parents anything you need below.</p>}
            </section>
          )}

          {open && (
            <section className="rounded-2xl border bg-card p-5 shadow-soft">
              <h2 className="mb-3 text-sm font-semibold">Your decision</h2>
              <HandlerPanel surface="admin" id={r.id} kind={r.kind} can={r.can} changes={r.details.changes?.map((c) => ({ field: c.field, to: c.to }))} childName={r.student.name.split(" ")[0]} />
            </section>
          )}
          {!open && r.decisionNote && r.thread.every((c) => c.body !== r.decisionNote) && <p className="rounded-xl bg-muted px-4 py-3 text-sm">{r.decisionNote}</p>}
        </div>

        <aside className="space-y-4 self-start lg:sticky lg:top-20">
          <section className="rounded-2xl border bg-card p-5 shadow-soft">
            <div className="flex items-center gap-3">
              <Avatar name={r.student.name} src={r.student.photo} size={48} />
              <div className="min-w-0">
                <p className="truncate font-semibold">{r.student.name}</p>
                <p className="text-sm text-muted-foreground">
                  {r.student.label ? `Class ${r.student.label}` : "No class"} · {r.admissionNo}
                </p>
              </div>
            </div>
            <Button asChild variant="outline" size="sm" className="mt-4 w-full">
              <Link href={`/admin/students/${r.student.id}`}>
                <UserRound /> Open profile
              </Link>
            </Button>
          </section>
          <section className="space-y-3 rounded-2xl border bg-card p-5 text-sm shadow-soft">
            <Row label="Raised by" value={`${r.raisedBy}${r.relation ? `, ${r.relation.toLowerCase()}` : ""}`} />
            {r.raisedMobile && (
              <Row
                label="Mobile"
                value={
                  <a href={`tel:+91${r.raisedMobile}`} className="flex items-center gap-1.5 font-medium text-primary">
                    <Phone className="size-3.5" /> +91 {prettyMobile(r.raisedMobile)}
                  </a>
                }
              />
            )}
            <Row label="Handled by" value={r.handledBy} />
            <Row label="Last activity" value={fmtDateTime(r.lastActivityAt, tz)} />
            {r.decidedAt && <Row label="Decided" value={fmtDateTime(r.decidedAt, tz)} />}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
