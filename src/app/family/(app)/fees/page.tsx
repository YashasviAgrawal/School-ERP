import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, ReceiptText, Wallet } from "lucide-react";
import { asOfDay, getParentContext, withChild, yearPicker } from "@/server/context/family";
import { familyFees } from "@/server/modules/fees/family";
import { YearChip } from "@/components/family/years";
import { MobileEmpty, MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Progress } from "@/components/ui/misc";
import { inr } from "@/components/fees/bits";
import { InstalmentList, PayButton } from "@/components/fees/family-pay";
import { cn, percent } from "@/lib/utils";

export const metadata = { title: "Fees" };

/** A child's fees for the year on screen (doc: "Student/parent app: Dues, online payment, receipts"). Parents only. */
export default async function FamilyFees() {
  const { child, t } = await getParentContext();
  const title = <MobilePageTitle title={t.fees.title} help={{ app: "family", topic: "fees" }} subtitle={child.classLabel ? `${child.firstName} · ${t.common.classLabel(child.classLabel)}` : child.firstName} action={<YearChip {...yearPicker(child)} />} />;
  if (!child.modules.includes("fees"))
    return (
      <div>
        {title}
        <EmptyState icon={Wallet} title={t.common.notUsed} description={t.fees.notUsed(child.school.name)} />
      </div>
    );
  const sessionId = child.sessionId;
  const year = child.year?.name ?? "";
  if (!sessionId)
    return (
      <div>
        {title}
        <EmptyState icon={Wallet} title={t.common.notInClassYet} description={t.common.notPlaced(child.firstName)} />
      </div>
    );
  const asOf = asOfDay(child);
  const data = await withChild(child.id, (tx) => familyFees(tx, child.schoolId, child.id, sessionId, asOf, { canPay: !child.readOnly, current: !child.pastYear }));
  const brand = child.school.brandColor;
  const d = data.dues;
  const now = d ? d.instalments.filter((i) => d.payNow.includes(i.id)) : [];
  const nowTotal = now.reduce((s, i) => s + i.toPay, 0);
  const nowFine = now.reduce((s, i) => s + i.fine.owed, 0);
  const overdue = now.some((i) => i.status === "overdue");

  return (
    <div className="space-y-4">
      {title}
      {data.pending && (
        <p className="flex gap-2.5 rounded-2xl bg-info-soft px-4 py-3 text-sm text-info">
          <Clock className="mt-0.5 size-4 shrink-0" /> {t.fees.pending}
        </p>
      )}

      {data.arrears.map((a) => (
        <div key={a.sessionId} className="rounded-2xl border border-danger/30 bg-danger-soft p-4" data-testid="arrears">
          <div className="flex items-center gap-3">
            <AlertTriangle className="size-5 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-danger">{t.fees.arrears(a.name)}</p>
              <p className="text-lg font-semibold tabular-nums">{inr(a.due)}</p>
            </div>
          </div>
          {data.canPay && a.instalmentIds.length > 0 && <PayButton studentId={child.id} sessionId={a.sessionId} instalmentIds={a.instalmentIds} label={t.fees.payNow(inr(a.due))} brandColor={brand} variant="default" className="mt-3" />}
        </div>
      ))}

      {!d ? (
        <EmptyState icon={Wallet} title={t.fees.notOut(year)} description={t.fees.notOutHint} />
      ) : (
        <>
          {d.totals.due <= 0 ? (
            <div className="flex items-center gap-4 rounded-3xl bg-success-soft p-5" data-testid="fees-hero">
              <span className="grid size-12 place-items-center rounded-2xl bg-success text-white">
                <CheckCircle2 className="size-6" />
              </span>
              <div>
                <p className="text-xl font-semibold tracking-tight text-success">{t.fees.allPaid}</p>
                <p className="text-sm text-muted-foreground">{t.fees.allPaidHint(year)}</p>
              </div>
            </div>
          ) : (
            <div className="brand-gradient relative overflow-hidden rounded-3xl p-5 shadow-lifted" data-testid="fees-hero">
              <div className="absolute -right-12 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
              <p className="relative text-sm opacity-85">{overdue ? t.fees.overdueNow : now[0]?.dueDate <= asOf ? t.fees.dueNow : t.fees.nextUp}</p>
              <p className="relative mt-0.5 text-4xl font-semibold tracking-tight tabular-nums">{inr(nowTotal)}</p>
              <p className="relative mt-1 text-sm opacity-90">
                {now.map((i) => i.name).join(", ")}
                {now[0] && ` · ${t.fees.dueOn(t.date(now[0].dueDate, "medium"))}`}
              </p>
              {nowFine > 0 && <p className="relative mt-1 text-sm font-medium">{t.fees.includesFine(inr(nowFine))}</p>}
              <div className="relative mt-4">
                {data.canPay ? (
                  <PayButton studentId={child.id} sessionId={sessionId} instalmentIds={d.payNow} label={t.fees.payNow(inr(nowTotal))} brandColor={brand} />
                ) : (
                  !child.readOnly && <p className="rounded-xl bg-white/15 px-3 py-2.5 text-sm">{t.fees.payAtOffice}</p>
                )}
              </div>
            </div>
          )}

          <div className="rounded-2xl border bg-card p-4 shadow-soft">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{t.fees.yearPaid(inr(d.totals.paid), inr(d.totals.payable))}</span>
              <span className="font-semibold tabular-nums">{percent(d.totals.paid, d.totals.payable)}%</span>
            </div>
            <Progress value={percent(d.totals.paid, d.totals.payable)} className="mt-2.5 h-2" />
            {d.totals.concession > 0 && <p className="mt-2 text-xs text-muted-foreground">{t.fees.concession(inr(d.totals.concession))}</p>}
          </div>

          <section>
            <SectionTitle>{t.fees.instalments}</SectionTitle>
            <InstalmentList studentId={child.id} sessionId={sessionId} instalments={d.instalments} canPay={data.canPay} preselect={[]} brandColor={brand} />
          </section>
        </>
      )}

      <section>
        <SectionTitle>{t.fees.receipts}</SectionTitle>
        {data.receipts.length ? (
          <div className="overflow-hidden rounded-2xl border bg-card shadow-soft" data-testid="family-receipts">
            {data.receipts.map((r) => (
              <Link key={r.id} href={`/family/fees/receipts/${r.id}`} className="flex items-center gap-3 border-b px-3 py-3 transition last:border-0 active:bg-muted">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", r.status === "cancelled" ? "bg-muted text-muted-foreground" : "bg-success-soft text-success")}>
                  <ReceiptText className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[15px] font-medium", r.status === "cancelled" && "line-through opacity-60")}>{r.receiptNo}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {t.date(r.paidOn, "medium")} · {r.status === "cancelled" ? t.fees.cancelled : r.source === "online" ? t.fees.paidOnline : (t.fees.mode[r.mode] ?? r.mode)}
                  </span>
                </span>
                <span className="text-[15px] font-semibold tabular-nums">{inr(r.amount)}</span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            ))}
          </div>
        ) : (
          <MobileEmpty>{t.fees.noReceipts}</MobileEmpty>
        )}
      </section>
    </div>
  );
}
