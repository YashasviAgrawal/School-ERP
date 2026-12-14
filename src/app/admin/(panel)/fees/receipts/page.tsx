import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { collectionSummary, listReceipts } from "@/server/modules/fees/collect";
import { receiptFilter } from "@/server/modules/fees/filters";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { ExportButton } from "@/components/common/bulk";
import { ReceiptList } from "@/components/fees/receipt-list";
import { DateRange } from "@/components/fees/date-range";
import { inr, MODE_LABEL } from "@/components/fees/bits";
import { addDays, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Receipts" };

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.hasAny("fees.view", "fees.collect")) return <NoAccess what="receipts" />;
  const today = todayISO(ctx.school.timeZone);
  const params = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
  const f = receiptFilter(params, today);
  const { rows, sum } = await withAdmin(async (tx) => ({ rows: await listReceipts(tx, ctx.school.id, f, 500), sum: await collectionSummary(tx, ctx.school.id, f.from, f.to) }));
  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(extra)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    return `/admin/fees/receipts${p.size ? `?${p}` : ""}`;
  };
  const month = `${today.slice(0, 7)}-01`;

  return (
    <div>
      <PageHeader
        eyebrow="Fees"
        title="Receipts"
        description="Every receipt, from the counter and online. A wrong one is cancelled with a reason; it keeps its number."
        actions={<ExportButton href={href({}).replace("/admin/fees/receipts", "/admin/fees/receipts/export")} />}
      />
      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <DateRange
            from={f.from}
            to={f.to}
            today={today}
            quick={[
              { label: "Today", from: today, to: today },
              { label: "Last 7 days", from: addDays(today, -6), to: today },
              { label: "This month", from: month, to: today },
            ]}
          />
          <UrlSearch placeholder="Receipt no., name or admission no." />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Collected in this period</p>
            <p className="text-2xl font-semibold tabular-nums" data-testid="period-total">
              {inr(sum.total)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Link href={href({ mode: undefined })} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", !f.mode ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted")}>
              All modes
            </Link>
            {sum.byMode.map((m) => (
              <Link key={m.mode} href={href({ mode: f.mode === m.mode ? undefined : m.mode })} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", f.mode === m.mode ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted")}>
                {MODE_LABEL[m.mode]} · {inr(m.total)}
              </Link>
            ))}
            <Link href={href({ status: f.status === "cancelled" ? undefined : "cancelled" })} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", f.status === "cancelled" ? "border-danger bg-danger-soft text-danger" : "bg-card hover:bg-muted")}>
              Cancelled only
            </Link>
          </div>
          {sum.byWho.length > 0 && (
            <p className="text-xs text-muted-foreground lg:ml-auto">
              {sum.byWho
                .slice(0, 4)
                .map((w) => `${w.name}: ${inr(w.total)}`)
                .join(" · ")}
            </p>
          )}
        </div>
      </Card>
      {rows.length ? <ReceiptList rows={rows} canCancel={ctx.perms.has("fees.cancel")} /> : <EmptyState icon={ReceiptText} title="No receipts in this period" description="Try a wider date range." />}
    </div>
  );
}
