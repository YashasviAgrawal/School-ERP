"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BulkBar, ExportPicked, useSelection } from "@/components/common/bulk";
import { KIND_STYLE, StatusBadge } from "@/components/requests/styles";
import { approveRequestsAction } from "@/server/modules/requests/actions";
import type { RequestKind, RequestStatus } from "@/server/modules/requests/schema";
import { fmtDate, fmtRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type RequestTableRow = {
  id: string;
  kind: RequestKind;
  type: string;
  status: RequestStatus;
  route: "office" | "class_teacher";
  summary: string;
  student: { name: string; photo: string | null; label: string | null };
  createdAt: string;
  lastActivityAt: string;
  late: boolean;
};

const OPEN: RequestStatus[] = ["submitted", "in_review"];
/** Same list as BULK_APPROVE_KINDS on the server, which has the final say. */
const APPROVABLE: RequestKind[] = ["leave", "certificate", "meeting"];

/** The requests list with selection for bulk Export and Approve. */
export function RequestTable({ rows, closedView, exportHref }: { rows: RequestTableRow[]; closedView: boolean; exportHref: string }) {
  const sel = useSelection(rows);
  const [confirm, setConfirm] = React.useState(false);
  const approvable = sel.picked.filter((r) => OPEN.includes(r.status) && APPROVABLE.includes(r.kind));

  return (
    <>
      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        <Table>
          <THead>
            <TR>
              <TH className="w-10 pr-0 pl-5">
                <Checkbox aria-label="Select all on this page" checked={sel.all ? true : sel.some ? "indeterminate" : false} onCheckedChange={sel.toggleAll} />
              </TH>
              <TH>Child</TH>
              <TH>Request</TH>
              <TH>Goes to</TH>
              <TH>{closedView ? "Closed" : "Raised"}</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const K = KIND_STYLE[r.kind];
              const on = sel.selected.has(r.id);
              return (
                <TR key={r.id} className={cn("group relative", on && "bg-primary/5 hover:bg-primary/5")} data-request={r.id}>
                  <TD className="relative z-10 w-10 pr-0 pl-5">
                    <Checkbox aria-label={`Select ${r.student.name}'s request`} checked={on} onCheckedChange={() => sel.toggle(r.id)} />
                  </TD>
                  <TD>
                    <Link href={`/admin/requests/${r.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                      <Avatar name={r.student.name} src={r.student.photo} size={34} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium group-hover:text-primary">{r.student.name}</span>
                        <span className="block text-xs text-muted-foreground">{r.student.label ? `Class ${r.student.label}` : "No class"}</span>
                      </span>
                    </Link>
                  </TD>
                  <TD className="max-w-md">
                    <span className="flex items-start gap-2.5">
                      <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg", K.tone)}>
                        <K.icon className="size-3.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium">{r.type}</span>
                        <span className="line-clamp-1 text-xs text-muted-foreground">{r.summary}</span>
                      </span>
                    </span>
                  </TD>
                  <TD className="whitespace-nowrap text-sm text-muted-foreground">{r.route === "office" ? "Office" : "Class teacher"}</TD>
                  <TD className={cn("whitespace-nowrap text-sm", r.late ? "font-medium text-warning" : "text-muted-foreground")}>
                    {closedView ? fmtDate(r.lastActivityAt, "short") : fmtRelative(r.createdAt)}
                  </TD>
                  <TD>
                    <StatusBadge status={r.status} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </div>

      <BulkBar count={sel.selected.size} onClear={sel.clear}>
        <ExportPicked href={exportHref} ids={sel.ids} />
        <Button
          size="sm"
          disabled={!approvable.length}
          onClick={() => setConfirm(true)}
          title={approvable.length ? undefined : "Only open leave, certificate and meeting requests can be approved together"}
        >
          <Check /> Approve
          {approvable.length && approvable.length !== sel.selected.size ? ` ${approvable.length}` : ""}
        </Button>
      </BulkBar>

      <ApproveDialog open={confirm} onOpenChange={setConfirm} picked={sel.picked} approvable={approvable} onDone={sel.clear} />
    </>
  );
}

function ApproveDialog({
  open,
  onOpenChange,
  picked,
  approvable,
  onDone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  picked: RequestTableRow[];
  approvable: RequestTableRow[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const left = picked.length - approvable.length;
  const leave = approvable.filter((r) => r.kind === "leave").length;
  const n = approvable.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setError(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            Approve {n} request{n === 1 ? "" : "s"}?
          </DialogTitle>
          <DialogDescription>
            Each parent gets a notification that their request was approved.
            {leave > 0 && " Approved leave shows on the class register for those days."}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border bg-muted/30 p-3 text-sm">
          {approvable.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3">
              <span className="truncate font-medium">{r.student.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.type}</span>
            </li>
          ))}
        </ul>
        {left > 0 && (
          <p className="text-sm text-muted-foreground">
            {left === 1 ? "One chosen request stays as it is" : `${left} chosen requests stay as they are`}: closed ones, profile corrections and questions are handled one by one.
          </p>
        )}
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await approveRequestsAction(
                  "admin",
                  approvable.map((r) => r.id),
                );
                if (!res.ok) return void setError(res.error.message);
                const { approved, skipped } = res.data;
                if (approved.length) toast.success(`Approved ${approved.length} request${approved.length === 1 ? "" : "s"}`);
                if (skipped.length) toast.warning(`${skipped.length} not approved: ${skipped[0].reason}${skipped.length > 1 ? " and more" : ""}`);
                onOpenChange(false);
                onDone();
                router.refresh();
              })
            }
          >
            <Check /> Approve
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
