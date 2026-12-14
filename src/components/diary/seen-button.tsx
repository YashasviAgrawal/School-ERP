"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markDiarySeenAction } from "@/server/modules/diary/actions";
import { useT } from "@/lib/i18n/client";

/** "Seen" for the whole day's diary of one child — teachers see how many families have read it. */
export function SeenButton({ studentId, entryIds, allSeen, name }: { studentId: string; entryIds: string[]; allSeen: boolean; name: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [done, setDone] = React.useState(allSeen);
  if (done)
    return (
      <p className="flex items-center justify-center gap-2 rounded-2xl bg-success-soft px-4 py-3 text-sm font-medium text-success">
        <CheckCheck className="size-4" /> {t.diary.seen}
      </p>
    );
  return (
    <Button
      className="h-12 w-full text-base"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await markDiarySeenAction(studentId, entryIds);
          if (!res.ok) return void toast.error(res.error.message);
          setDone(true);
          toast.success(t.diary.markedSeen, { description: t.diary.markedSeenHint(name) });
          router.refresh();
        })
      }
    >
      <CheckCheck /> {t.diary.markSeen}
    </Button>
  );
}
