import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, BadgePercent, CircleDollarSign, Info, Phone, Wallet } from "lucide-react";
import { and, eq, isNull } from "drizzle-orm";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { students } from "@/server/core/people/schema";
import { photoSrc } from "@/server/core/files";
import { listGuardians } from "@/server/core/people/guardians";
import { arrears, lateFineRule, studentDues } from "@/server/modules/fees/dues";
import { listConcessions, listHeads, studentOptions } from "@/server/modules/fees/setup";
import { listReceipts } from "@/server/modules/fees/collect";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader, StatCard } from "@/components/ui/display";
import { Avatar } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { inr } from "@/components/fees/bits";
import { CollectPanel } from "@/components/fees/collect-panel";
import { StudentOptions } from "@/components/fees/student-options";
import { ReceiptList } from "@/components/fees/receipt-list";
import { todayISO } from "@/lib/dates";
import { isUuid, prettyMobile } from "@/lib/utils";

export const metadata = { title: "Student fees" };

export default async function StudentFeesPage({ params, searchParams }: { params: Promise<{ studentId: string }>; searchParams: Promise<{ session?: string }> }) {
  const { studentId } = await params;
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return <NoAccess what="fees" />;
  if (!isUuid(studentId)) notFound();
  const session = ctx.sessions.find((s) => s.id === sp.session) ?? ctx.session;
  if (!session) return <EmptyState icon={Wallet} title="No session yet" />;
  const today = todayISO(ctx.school.timeZone);
  const showContacts = ctx.perms.has("guardians.contact");

  const data = await withAdmin(async (tx) => {
    const [st] = await tx.select().from(students).where(and(eq(students.schoolId, ctx.school.id), eq(students.id, studentId), isNull(students.deletedAt)));
    if (!st) return null;
    const [dues, options, heads, concessions, receipts, earlier, guardians, rule] = await Promise.all([
      studentDues(tx, ctx.school.id, studentId, session.id, today, { includeDrafts: false }),
      studentOptions(tx, ctx.school.id, session.id, studentId),
      listHeads(tx, ctx.school.id),
      listConcessions(tx, ctx.school.id, null),
      listReceipts(tx, ctx.school.id, { studentId }, 100),
      arrears(tx, ctx.school.id, studentId, session.id, today),
      listGuardians(tx, ctx.school.id, studentId),
      lateFineRule(tx, ctx.school.id),
    ]);
    return { st, dues, options, heads, concessions, receipts, earlier, guardians, rule };
  });
  if (!data) notFound();
  const { st, dues } = data;
  const name = [st.firstName, st.lastName].filter(Boolean).join(" ");
  const canCollect = ctx.perms.has("fees.collect");
  const totals = dues?.totals;

  return (
    <div>
      <Link href={canCollect ? "/admin/fees/collect" : "/admin/fees/dues"} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {canCollect ? "Find another student" : "Dues"}
      </Link>
      <PageHeader
        eyebrow={`Fees · ${session.name}`}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={name} src={photoSrc(st.photoUrl)} size={44} />
            <span className="min-w-0">
              <span className="block truncate">{name}</span>
              <span className="block text-sm font-normal text-muted-foreground">
                {st.admissionNo}
                {dues?.sectionLabel ? ` · ${dues.sectionLabel}` : " · not in a class this session"}
                {dues?.newAdmission ? " · new admission" : ""}
              </span>
            </span>
          </span>
        }
      />

      {data.earlier.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft/60 px-4 py-3 text-sm">
          <AlertTriangle className="size-4 text-warning" />
          <span className="font-medium">Still owed from earlier years:</span>
          {data.earlier.map((e) => (
            <Link key={e.sessionId} href={`/admin/fees/students/${studentId}?session=${e.sessionId}`} className="rounded-full bg-card px-2.5 py-0.5 font-medium shadow-soft hover:text-primary">
              {e.name}: {inr(e.dues.totals.due)}
            </Link>
          ))}
        </div>
      )}
      {session.id !== ctx.session?.id && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-muted/70 px-4 py-3 text-sm text-muted-foreground">
          <Info className="size-4" /> Showing {session.name}.{" "}
          <Link href={`/admin/fees/students/${studentId}`} className="font-medium text-primary">
            Back to {ctx.session?.name}
          </Link>
        </div>
      )}

      {!dues || dues.structure !== "published" ? (
        <Card>
          <EmptyState
            icon={Wallet}
            title={!dues ? `${st.firstName} isn't in a class in ${session.name}` : dues.structure === "draft" ? `${dues.className}'s fees aren't published yet` : `No fee structure for ${dues.className} yet`}
            description={!dues ? "Fees follow the class a student is enrolled in." : "Once the structure is published, this student's dues appear here and parents see them in the app."}
          />
        </Card>
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Fees for the year" value={inr(totals!.payable)} icon={Wallet} tone="primary" hint={totals!.concession ? `After ${inr(totals!.concession)} concession` : "No concession"} />
            <StatCard label="Paid" value={inr(totals!.paid)} icon={CircleDollarSign} tone="success" hint={totals!.advance ? `${inr(totals!.advance)} paid ahead` : `${data.receipts.filter((r) => r.status === "paid" && r.sessionId === session.id).length} receipts`} />
            <StatCard label="Still to pay" value={inr(totals!.due)} icon={BadgePercent} tone={totals!.due ? "info" : "success"} hint={totals!.fineOwed ? `Includes ${inr(totals!.fineOwed)} late fine` : dues.next ? `Next: ${dues.next.name}` : "All paid"} />
            <StatCard label="Overdue" value={inr(totals!.overdue)} icon={AlertTriangle} tone={totals!.overdue ? "danger" : "success"} hint={totals!.overdue ? "Past the due date" : "Nothing overdue"} />
          </div>
          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <CollectPanel
              studentId={studentId}
              sessionId={session.id}
              firstName={st.firstName}
              today={today}
              canCollect={canCollect}
              canWaive={ctx.perms.has("fees.concession")}
              fineRule={data.rule.mode === "none" ? null : data.rule.mode === "flat" ? `${inr(data.rule.amount)} once, ${data.rule.graceDays} days after the due date` : `${inr(data.rule.amount)} a day after ${data.rule.graceDays} days${data.rule.max ? `, at most ${inr(data.rule.max)}` : ""}`}
              instalments={dues.instalments.map((d) => ({ id: d.id, name: d.name, dueDate: d.dueDate, status: d.status, payable: d.payable, paid: d.paid, balance: d.balance, advance: d.advance, fine: d.fine, lines: d.lines.map((l) => ({ headId: l.headId, head: l.head, amount: l.amount, concession: l.concession, payable: l.payable, paid: l.paid })) }))}
            />
            <div className="space-y-6">
              <ReceiptList rows={data.receipts.filter((r) => r.sessionId === session.id)} canCancel={ctx.perms.has("fees.cancel")} compact />
              <StudentOptions
                sessionId={session.id}
                studentId={studentId}
                firstName={st.firstName}
                canManage={ctx.perms.has("fees.manage")}
                canConcede={ctx.perms.has("fees.concession")}
                added={data.options.heads.map((h) => ({ headId: h.headId, name: h.name, amount: h.amount, note: h.note }))}
                optional={data.heads.filter((h) => h.applies === "opted").map((h) => ({ id: h.id, name: h.name }))}
                given={data.options.concessions.map((c) => ({ id: c.concessionId, name: c.name, label: c.mode === "percent" ? `${c.value}%` : `${inr(c.value)} per instalment`, note: c.note, by: c.grantedByName }))}
                concessions={data.concessions.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: c.name, label: c.mode === "percent" ? `${c.value}%` : `${inr(c.value)} per instalment` }))}
              />
              {showContacts && data.guardians.length > 0 && (
                <Card className="p-5">
                  <h2 className="mb-3 font-semibold">Parents</h2>
                  <ul className="space-y-2.5">
                    {data.guardians.map((g) => (
                      <li key={g.linkId} className="flex items-center gap-3 text-sm">
                        <span className="flex size-8 items-center justify-center rounded-full bg-muted">
                          <Phone className="size-3.5 text-muted-foreground" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{g.name}</span>
                          <span className="block text-xs capitalize text-muted-foreground">{g.relation}</span>
                        </span>
                        {g.mobile && (
                          <a href={`tel:+91${g.mobile}`} className="font-medium tabular-nums text-primary">
                            {prettyMobile(g.mobile)}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
