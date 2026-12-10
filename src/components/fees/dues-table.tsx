"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { BellRing } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Avatar } from "@/components/ui/misc";
import { BulkBar, ExportPicked, useSelection } from "@/components/common/bulk";
import { DueBadge, inr, Money } from "@/components/fees/bits";
import { remindAction } from "@/server/modules/fees/actions";
import { fmtDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  name: string;
  admissionNo: string;
  photoUrl: string | null;
  classLabel: string | null;
  payable: number;
  paid: number;
  due: number;
  overdue: number;
  fine: number;
  next: { name: string; dueDate: string } | null;
  status: "paid" | "due" | "overdue" | "none";
};

/** Every student's position; tick some to remind their parents or export them. */
export function DuesTable({ rows, sessionId, canRemind, exportHref }: { rows: Row[]; sessionId: string; canRemind: boolean; exportHref: string }) {
  const sel = useSelection(rows, (r) => r.due > 0);
  const [pending, start] = React.useTransition();
  const remind = () =>
    start(async () => {
      const res = await remindAction(sessionId, sel.ids);
      if (!res.ok) return void toast.error(res.error.message);
      const { sent, skipped } = res.data;
      toast.success(sent ? `Reminder sent to ${sent} famil${sent === 1 ? "y" : "ies"}` : "No reminders sent", { description: skipped ? `${skipped} skipped: already reminded today, nothing due, or no parent on the app.` : undefined });
      sel.clear();
    });
  const totals = rows.reduce((t, r) => ({ due: t.due + r.due, overdue: t.overdue + r.overdue }), { due: 0, overdue: 0 });
  return (
    <>
      <Card className="overflow-hidden">
        <Table data-testid="dues-table">
          <THead>
            <TR>
              {canRemind && (
                <TH className="w-10">
                  <Checkbox checked={sel.all ? true : sel.some ? "indeterminate" : false} disabled={!sel.any} onCheckedChange={sel.toggleAll} aria-label="Select all with dues" />
                </TH>
              )}
              <TH>Student</TH>
              <TH>Class</TH>
              <TH className="text-right">Fees</TH>
              <TH className="text-right">Paid</TH>
              <TH className="text-right">Still due</TH>
              <TH className="text-right">Overdue</TH>
              <TH>Next</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} data-state={sel.selected.has(r.id) ? "selected" : undefined}>
                {canRemind && (
                  <TD>
                    <Checkbox checked={sel.selected.has(r.id)} disabled={r.due <= 0} onCheckedChange={() => sel.toggle(r.id)} aria-label={`Select ${r.name}`} />
                  </TD>
                )}
                <TD>
                  <Link href={`/admin/fees/students/${r.id}?session=${sessionId}`} className="flex items-center gap-2.5 hover:text-primary">
                    <Avatar name={r.name} src={r.photoUrl} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">{r.admissionNo}</span>
                    </span>
                  </Link>
                </TD>
                <TD className="whitespace-nowrap">{r.classLabel ?? "-"}</TD>
                <TD className="text-right"><Money value={r.payable} muted /></TD>
                <TD className="text-right text-success"><Money value={r.paid} muted /></TD>
                <TD className="text-right font-medium"><Money value={r.due} muted /></TD>
                <TD className={cn("text-right", r.overdue > 0 && "font-semibold text-danger")}>
                  <Money value={r.overdue} muted />
                  {r.fine > 0 && <span className="block text-[11px] font-normal">incl. {inr(r.fine)} fine</span>}
                </TD>
                <TD className="whitespace-nowrap">
                  {r.status === "paid" || r.status === "none" ? <DueBadge status={r.status} /> : r.next ? (
                    <span className="text-sm">
                      {r.next.name}
                      <span className="block text-xs text-muted-foreground">{fmtDate(r.next.dueDate, "medium")}</span>
                    </span>
                  ) : null}
                </TD>
              </TR>
            ))}
          </TBody>
          <tfoot>
            <tr className="border-t bg-muted/40 text-sm font-semibold">
              <td colSpan={canRemind ? 5 : 4} className="px-5 py-3">{rows.length} student{rows.length === 1 ? "" : "s"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{inr(totals.due)}</td>
              <td className="px-4 py-3 text-right tabular-nums text-danger">{inr(totals.overdue)}</td>
              <td />
            </tr>
          </tfoot>
        </Table>
      </Card>
      <BulkBar count={sel.selected.size} onClear={sel.clear} noun={["student", "students"]}>
        <ExportPicked href={exportHref} ids={sel.ids} />
        <Button size="sm" loading={pending} onClick={remind} data-testid="remind">
          <BellRing /> Remind parents
        </Button>
      </BulkBar>
    </>
  );
}
