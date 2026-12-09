"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleCheck, Pencil, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { acknowledgeNoticeAction, readNoticeAction, readStaffNoticeAction, withdrawAnnouncementAction } from "@/server/modules/announcements/actions";
import { fmtDateTime } from "@/lib/dates";

/** Edit and withdraw, for the sender (or the office). */
export function SenderActions({ surface, id, status, editHref, afterHref, size = "md" }: { surface: "admin" | "teacher"; id: string; status: "sent" | "scheduled"; editHref: string; afterHref: string; size?: "md" | "sm" }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button asChild variant="outline" size={size}>
        <Link href={editHref}>
          <Pencil /> Edit
        </Link>
      </Button>
      <Button variant="outline" size={size} className="text-danger hover:text-danger" onClick={() => setOpen(true)}>
        <Undo2 /> {status === "scheduled" ? "Cancel" : "Withdraw"}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={status === "scheduled" ? "Cancel this scheduled notice?" : "Withdraw this notice?"}
        description={
          status === "scheduled"
            ? "It won't go out. Nobody has seen it yet."
            : "It disappears from everyone's notices. People who already read it may remember it, so send a short correction if something was wrong."
        }
        confirmLabel={status === "scheduled" ? "Cancel notice" : "Withdraw"}
        onConfirm={async () => {
          const res = await withdrawAnnouncementAction(surface, id);
          if (res.ok) {
            toast.success(status === "scheduled" ? "Scheduled notice cancelled" : "Notice withdrawn");
            router.push(afterHref);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

/** Opening a notice marks it read (once, quietly). */
export function MarkRead({ studentId, id, staff }: { studentId?: string; id: string; staff?: boolean }) {
  const router = useRouter();
  React.useEffect(() => {
    let live = true;
    void (staff ? readStaffNoticeAction(id) : readNoticeAction(studentId!, id)).then((r) => live && r.ok && router.refresh());
    return () => {
      live = false;
    };
  }, [id, studentId, staff, router]);
  return null;
}

/** "Acknowledge" on a notice that asks for it. */
export function AcknowledgeButton({ studentId, id, acknowledgedAt, timeZone, childName }: { studentId: string; id: string; acknowledgedAt: string | null; timeZone: string; childName: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [done, setDone] = React.useState<string | null>(acknowledgedAt);
  if (done)
    return (
      <div className="flex items-center gap-3 border-t bg-success-soft/50 px-5 py-4">
        <CircleCheck className="size-6 shrink-0 text-success" />
        <div className="text-sm">
          <p className="font-semibold">You acknowledged this</p>
          <p className="text-xs text-muted-foreground">{fmtDateTime(done, timeZone)} · the school can see it</p>
        </div>
      </div>
    );
  return (
    <div className="border-t bg-warning-soft/40 px-5 py-4">
      <p className="mb-3 text-sm">
        The school has asked parents to confirm they&apos;ve read this{childName ? ` for ${childName}` : ""}.
      </p>
      <Button
        className="h-12 w-full text-base"
        loading={pending}
        onClick={() =>
          start(async () => {
            const res = await acknowledgeNoticeAction(studentId, id);
            if (!res.ok) return void toast.error(res.error.message);
            setDone(res.data.acknowledgedAt);
            toast.success("Acknowledged", { description: "Thank you. The school can see you've read it." });
            router.refresh();
          })
        }
      >
        <CircleCheck /> Acknowledge
      </Button>
    </div>
  );
}
