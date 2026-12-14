import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Download, XCircle } from "lucide-react";
import { getParentContext, withChild } from "@/server/context/family";
import { AppError } from "@/server/core/http/errors";
import { familyReceipt } from "@/server/modules/fees/family";
import { buttonVariants } from "@/components/ui/button";
import { inr } from "@/components/fees/bits";
import { cn, isUuid } from "@/lib/utils";

export const metadata = { title: "Receipt" };

export default async function FamilyReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ paid?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { child, t } = await getParentContext();
  if (!isUuid(id) || !child.modules.includes("fees")) notFound();
  const r = await withChild(child.id, (tx) => familyReceipt(tx, child.schoolId, child.id, id)).catch((e) => {
    if (e instanceof AppError && e.status === 404) return null;
    throw e;
  });
  if (!r) notFound();
  const cancelled = r.status === "cancelled";
  const rows: [string, string][] = [
    [t.fees.receiptNo, r.receiptNo],
    [t.fees.date, t.date(r.paidOn, "long")],
    [t.fees.student, `${r.student.name}${r.student.classLabel ? ` · ${t.common.classLabel(r.student.classLabel)}` : ""}`],
    [t.fees.year, r.session],
    [t.fees.howPaid, t.fees.mode[r.mode] ?? r.mode],
    ...(r.reference ? ([[t.fees.reference, r.reference]] as [string, string][]) : []),
  ];

  return (
    <div className="space-y-4">
      <Link href="/family/fees" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.fees.title}
      </Link>
      {sp.paid && !cancelled && (
        <div className="flex items-center gap-3 rounded-2xl bg-success-soft p-4 text-success" data-testid="paid-banner">
          <CheckCircle2 className="size-6 shrink-0" />
          <div>
            <p className="font-semibold">{t.fees.received}</p>
            <p className="text-sm">{t.fees.receivedHint(r.receiptNo)}</p>
          </div>
        </div>
      )}
      {cancelled && (
        <div className="flex items-start gap-3 rounded-2xl bg-danger-soft p-4 text-sm text-danger">
          <XCircle className="mt-0.5 size-5 shrink-0" /> {t.fees.cancelledNote(r.cancelledReason ?? "")}
        </div>
      )}
      <div className={cn("overflow-hidden rounded-3xl border bg-card shadow-soft", cancelled && "opacity-70")} data-testid="family-receipt">
        <div className="border-b bg-muted/40 px-5 py-4 text-center">
          <p className="text-sm text-muted-foreground">{r.school.name}</p>
          <p className="mt-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">{t.fees.receipt}</p>
          <p className={cn("mt-1 text-3xl font-semibold tracking-tight tabular-nums", cancelled && "line-through")}>{inr(r.amount)}</p>
        </div>
        <dl className="divide-y px-5">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mx-5 mb-5 mt-2 space-y-1.5 rounded-2xl bg-muted/50 p-3.5 text-sm">
          {r.lines.map((l, n) => (
            <div key={n} className="flex justify-between gap-3">
              <span className="text-muted-foreground">
                {l.instalment} · {l.head}
              </span>
              <span className="tabular-nums">{inr(l.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between gap-3 border-t pt-1.5 font-semibold">
            <span>{t.fees.total}</span>
            <span className="tabular-nums">{inr(r.amount)}</span>
          </div>
        </div>
      </div>
      <a href={`/family/fees/receipts/${r.id}/pdf`} className={cn(buttonVariants({ size: "lg", variant: "outline" }), "w-full rounded-2xl")} data-testid="download-receipt">
        <Download /> {t.fees.download}
      </a>
    </div>
  );
}
