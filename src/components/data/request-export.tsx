"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileArchive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requestSchoolExportAction } from "@/server/core/data/actions";

/** "Make an export" in the admin panel's School data page. */
export function RequestExportButton({ busy }: { busy: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button
      loading={pending}
      disabled={busy}
      title={busy ? "An export is being made" : undefined}
      onClick={() =>
        start(async () => {
          const res = await requestSchoolExportAction();
          if (!res.ok) return void toast.error(res.error.message);
          toast("Making your export", { description: "It's listed below and is usually ready in a minute." });
          router.refresh();
        })
      }
    >
      <FileArchive /> Make an export
    </Button>
  );
}
