"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmDraftsAction } from "@/server/core/academics/actions";

export function ConfirmDraftsButton({ sessionId, count }: { sessionId: string; count: number }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await confirmDraftsAction(sessionId);
          if (!res.ok) return void toast.error(res.error.message);
          toast.success(`${res.data} assignments confirmed`);
          router.refresh();
        })
      }
    >
      <CheckCheck /> Keep all {count}
    </Button>
  );
}
