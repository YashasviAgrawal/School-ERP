"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { setStaffRolesAction } from "@/server/core/rbac/actions";
import { cn, firstName } from "@/lib/utils";
import type { RoleLite } from "./role-dialogs";

export function StaffRolesDialog({
  userId,
  name,
  roles,
  current,
  size = "sm",
  variant = "outline",
  label = "Change roles",
}: {
  userId: string;
  name: string;
  roles: RoleLite[];
  current: string[];
  size?: "sm" | "md";
  variant?: "outline" | "default" | "ghost";
  label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(new Set(current));
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const openDialog = () => {
    setPicked(new Set(current));
    setError(null);
    setOpen(true);
  };

  const save = () =>
    start(async () => {
      const res = await setStaffRolesAction(userId, [...picked]);
      if (!res.ok) return setError(res.error.message);
      toast.success(`Roles updated for ${name}`);
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <Button size={size} variant={variant} onClick={openDialog}>
        <UserCog /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Roles for {name}</DialogTitle>
            <DialogDescription>A person can have more than one role; they get everything each role allows.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {roles.map((r) => {
              const checked = picked.has(r.id);
              return (
                <label
                  key={r.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:bg-muted/50",
                    checked && "border-primary/40 bg-primary/[0.04]",
                  )}
                >
                  <Checkbox
                    className="mt-0.5"
                    aria-label={r.name}
                    checked={checked}
                    onCheckedChange={(v) =>
                      setPicked((s) => {
                        const next = new Set(s);
                        if (v) next.add(r.id);
                        else next.delete(r.id);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span className="size-2 rounded-full" style={{ background: r.color }} />
                      {r.name}
                      {!r.isSystem && <span className="text-xs font-normal text-muted-foreground">Custom</span>}
                    </span>
                    {r.description && <span className="mt-0.5 block text-xs text-muted-foreground">{r.description}</span>}
                  </span>
                </label>
              );
            })}
          </div>
          {picked.size === 0 && <p className="text-xs text-warning">With no role, {firstName(name)} can&apos;t open the admin or teacher apps.</p>}
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending}>
              Save roles
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
