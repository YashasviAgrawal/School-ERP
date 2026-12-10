"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { payTestOrderAction } from "@/server/modules/fees/actions";
import { useT } from "@/lib/i18n/client";

/** The development gateway's two buttons: the payment goes through, or the bank declines it. */
export function TestCheckout({ studentId, orderId }: { studentId: string; orderId: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const go = (outcome: "success" | "failure") =>
    start(async () => {
      const res = await payTestOrderAction(studentId, orderId, outcome);
      if (!res.ok) return void toast.error(res.error.message);
      if (res.data.status === "paid" && res.data.paymentId) return router.push(`/family/fees/receipts/${res.data.paymentId}?paid=1`);
      toast.error(t.fees.failed);
      router.push("/family/fees");
    });
  return (
    <div className="space-y-2.5">
      <Button size="lg" className="w-full rounded-2xl" onClick={() => go("success")} disabled={pending} data-testid="test-pay">
        <CheckCircle2 /> {t.fees.testPay}
      </Button>
      <Button size="lg" variant="outline" className="w-full rounded-2xl" onClick={() => go("failure")} disabled={pending} data-testid="test-fail">
        <XCircle /> {t.fees.testFail}
      </Button>
    </div>
  );
}
