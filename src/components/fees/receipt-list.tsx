"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CreditCard, MoreHorizontal, Printer, ReceiptText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { EmptyState, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Avatar } from "@/components/ui/misc";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { inr, Money, MODE_LABEL } from "@/components/fees/bits";
import { cancelReceiptAction } from "@/server/modules/fees/actions";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type ReceiptRowView = {
  id: string;
  receiptNo: string;
  studentId: string;
  sessionId: string;
  amount: number;
  mode: string;
  reference: string | null;
  paidOn: string;
  source: "counter" | "online";
  collectedByName: string;
  status: "paid" | "cancelled";
  cancelReason: string | null;
  student: { name: string; admissionNo: string; photoUrl: string | null };
};

function useCancel() {
  const router = useRouter();
  const [target, setTarget] = React.useState<ReceiptRowView | null>(null);
  const [reason, setReason] = React.useState("");
  const dialog = (
    <ConfirmDialog
      open={!!target}
      onOpenChange={(v) => {
        if (!v) {
          setTarget(null);
          setReason("");
        }
      }}
      title={`Cancel receipt ${target?.receiptNo ?? ""}?`}
      description={target ? `${inr(target.amount)} from ${target.student.name}. The receipt keeps its number and shows as cancelled; the amount goes back on the student's dues, and the parents are told.` : undefined}
      confirmLabel="Cancel receipt"
      tone="danger"
      icon={<Ban />}
      onConfirm={async () => {
        const res = await cancelReceiptAction(target!.id, reason);
        if (res.ok) {
          toast.success(`Receipt ${target!.receiptNo} cancelled`);
          setReason("");
          router.refresh();
        }
        return res;
      }}
    >
      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why, e.g. cheque bounced, wrong student" className="min-h-20" autoFocus />
    </ConfirmDialog>
  );
  return { open: setTarget, dialog };
}

/** A student's receipts on their fee page (compact), or the school's receipts list. */
export function ReceiptList({ rows, canCancel, compact }: { rows: ReceiptRowView[]; canCancel: boolean; compact?: boolean }) {
  const cancel = useCancel();
  if (compact)
    return (
      <Card className="overflow-hidden">
        <div className="border-b px-5 py-4">
          <h2 className="font-semibold">Receipts</h2>
        </div>
        {rows.length ? (
          <ul className="divide-y" data-testid="student-receipts">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", r.status === "cancelled" ? "bg-muted text-muted-foreground" : r.source === "online" ? "bg-info-soft text-info" : "bg-success-soft text-success")}>
                  {r.source === "online" ? <CreditCard className="size-4" /> : <ReceiptText className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", r.status === "cancelled" && "line-through text-muted-foreground")}>{r.receiptNo}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {fmtDate(r.paidOn, "medium")} · {MODE_LABEL[r.mode]}
                    {r.status === "cancelled" && r.cancelReason ? ` · ${r.cancelReason}` : ""}
                  </p>
                </div>
                {r.status === "cancelled" ? <Badge tone="danger">Cancelled</Badge> : <Money value={r.amount} className="text-sm font-semibold" />}
                <RowMenu r={r} canCancel={canCancel} onCancel={cancel.open} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact icon={ReceiptText} title="No receipts this session" />
        )}
        {cancel.dialog}
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      <Table>
        <THead>
          <TR>
            <TH>Receipt</TH>
            <TH>Student</TH>
            <TH>Date</TH>
            <TH>Paid by</TH>
            <TH>Received by</TH>
            <TH className="text-right">Amount</TH>
            <TH className="w-10" />
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id} className={cn(r.status === "cancelled" && "bg-muted/30")}>
              <TD>
                <span className={cn("font-medium tabular-nums", r.status === "cancelled" && "text-muted-foreground line-through")}>{r.receiptNo}</span>
                {r.status === "cancelled" && (
                  <span className="mt-0.5 block text-xs text-danger" title={r.cancelReason ?? ""}>
                    Cancelled{r.cancelReason ? `: ${r.cancelReason}` : ""}
                  </span>
                )}
              </TD>
              <TD>
                <Link href={`/admin/fees/students/${r.studentId}?session=${r.sessionId}`} className="flex items-center gap-2.5 hover:text-primary">
                  <Avatar name={r.student.name} src={r.student.photoUrl} size={30} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.student.name}</span>
                    <span className="block text-xs text-muted-foreground">{r.student.admissionNo}</span>
                  </span>
                </Link>
              </TD>
              <TD className="whitespace-nowrap text-muted-foreground">{fmtDate(r.paidOn, "medium")}</TD>
              <TD>
                <span className="flex items-center gap-1.5">
                  {r.source === "online" && <CreditCard className="size-3.5 text-info" />}
                  {MODE_LABEL[r.mode]}
                </span>
                {r.reference && <span className="block max-w-40 truncate text-xs text-muted-foreground">{r.reference}</span>}
              </TD>
              <TD className="text-muted-foreground">{r.source === "online" ? "Parent, online" : r.collectedByName}</TD>
              <TD className="text-right font-semibold">
                <Money value={r.amount} className={cn(r.status === "cancelled" && "text-muted-foreground line-through")} />
              </TD>
              <TD>
                <RowMenu r={r} canCancel={canCancel} onCancel={cancel.open} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {cancel.dialog}
    </Card>
  );
}

function RowMenu({ r, canCancel, onCancel }: { r: ReceiptRowView; canCancel: boolean; onCancel: (r: ReceiptRowView) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Receipt ${r.receiptNo} actions`}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <a href={`/admin/fees/receipts/${r.id}/pdf`} target="_blank" rel="noreferrer">
            <Printer /> Print receipt
          </a>
        </DropdownMenuItem>
        {canCancel && r.status === "paid" && (
          <DropdownMenuItem onSelect={() => onCancel(r)} className="text-danger">
            <Ban /> Cancel receipt
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
