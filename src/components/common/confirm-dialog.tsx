"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/action";
import { useT } from "@/lib/i18n/client";

/**
 * Ask before doing something that is hard to undo. `onConfirm` returns the
 * server action's result: an error stays in the dialog, success closes it.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  tone = "default",
  icon,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel?: React.ReactNode;
  tone?: "default" | "danger";
  icon?: React.ReactNode;
  onConfirm: () => Promise<ActionResult<unknown> | void>;
}) {
  const t = useT();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const change = (next: boolean) => {
    if (!next) setError(null);
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => change(false)}>
            {t.common.cancel}
          </Button>
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            loading={pending}
            onClick={() =>
              start(async () => {
                const res = await onConfirm();
                if (res && !res.ok) setError(res.error.message);
                else change(false);
              })
            }
          >
            {icon}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
