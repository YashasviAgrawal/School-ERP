import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FlaskConical } from "lucide-react";
import { getParentContext, withChild } from "@/server/context/family";
import { orderOf } from "@/server/modules/fees/online";
import { testGatewayAllowed } from "@/server/modules/fees/gateway";
import { inr } from "@/components/fees/bits";
import { TestCheckout } from "@/components/fees/test-checkout";
import { isUuid } from "@/lib/utils";

export const metadata = { title: "Test payment" };

/** The built-in test gateway (development servers only): stands in for Razorpay's page. */
export default async function TestCheckoutPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const { child, user, t } = await getParentContext();
  if (!isUuid(orderId) || !testGatewayAllowed() || !child.modules.includes("fees")) notFound();
  const o = await withChild(child.id, (tx) => orderOf(tx, child.schoolId, orderId));
  if (!o || o.userId !== user.id || o.studentId !== child.id || o.provider !== "test") notFound();
  if (o.status === "paid" && o.paymentId) redirect(`/family/fees/receipts/${o.paymentId}`);
  if (o.status !== "created") redirect("/family/fees");
  return (
    <div className="space-y-5">
      <Link href="/family/fees" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.fees.title}
      </Link>
      <div className="rounded-3xl border bg-card p-6 text-center shadow-soft">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-warning-soft text-warning">
          <FlaskConical className="size-6" />
        </span>
        <h1 className="mt-3 text-xl font-semibold tracking-tight">{t.fees.testTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.fees.testHint}</p>
        <p className="mt-5 text-4xl font-semibold tracking-tight tabular-nums" data-testid="test-amount">
          {inr(o.amount)}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {child.name} · {child.school.name}
        </p>
      </div>
      <TestCheckout studentId={child.id} orderId={o.id} />
    </div>
  );
}
