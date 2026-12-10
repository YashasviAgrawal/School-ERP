"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { removeDiaryAction } from "@/server/modules/diary/actions";

/** The office taking down an entry that shouldn't have gone out (logged in the audit trail). */
export function RemoveEntry({ id, what }: { id: string; what: string }) {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Remove entry" className="-mr-1 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-danger-soft hover:text-danger">
        <Trash2 className="size-4" />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title="Remove this entry?"
        description={`${what} will disappear from parents' diary. The teacher is not told automatically; the removal is recorded in the audit log.`}
        confirmLabel="Remove"
        onConfirm={async () => {
          const res = await removeDiaryAction(id);
          if (res.ok) {
            toast.success("Entry removed");
            setOpen(false);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}
