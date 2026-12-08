"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, MoreHorizontal, Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ROLE_COLORS } from "@/server/core/rbac/registry";
import { createRoleAction, deleteRoleAction, updateRoleAction } from "@/server/core/rbac/actions";
import { cn } from "@/lib/utils";

export type RoleLite = { id: string; name: string; description: string | null; color: string; isSystem: boolean; memberCount?: number };

/* ---------------------------------------------------------------- form */

export function RoleFormDialog({
  open,
  onOpenChange,
  mode,
  role,
  roles = [],
  copyFrom,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  role?: RoleLite;
  roles?: RoleLite[];
  copyFrom?: RoleLite;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const initial = React.useMemo(
    () => ({
      name: role?.name ?? (copyFrom ? `${copyFrom.name} (copy)` : ""),
      description: role?.description ?? copyFrom?.description ?? "",
      color: role?.color ?? ROLE_COLORS[(roles.length + 2) % ROLE_COLORS.length],
      copyFromRoleId: copyFrom?.id ?? "",
    }),
    [role, copyFrom, roles.length],
  );
  const [form, setForm] = React.useState(initial);
  const [lastOpen, setLastOpen] = React.useState(open);
  if (open !== lastOpen) {
    // reset the form each time the dialog opens
    setLastOpen(open);
    if (open) {
      setForm(initial);
      setError(null);
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const input = { name: form.name, description: form.description, color: form.color };
      if (mode === "create") {
        const res = await createRoleAction({ ...input, copyFromRoleId: form.copyFromRoleId || null });
        if (!res.ok) return setError(res.error.message);
        toast.success(`Role “${form.name.trim()}” created`, { description: "Now choose what it can do." });
        onOpenChange(false);
        router.push(`/admin/roles/${res.data}`);
      } else if (role) {
        const res = await updateRoleAction(role.id, input);
        if (!res.ok) return setError(res.error.message);
        toast.success("Role updated");
        onOpenChange(false);
        router.refresh();
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{mode === "create" ? (copyFrom ? `Duplicate “${copyFrom.name}”` : "New role") : "Edit role"}</DialogTitle>
            <DialogDescription>
              {mode === "create"
                ? "A role is a set of permissions you can give to any staff member — for example “Exam coordinator”."
                : "Change the name, description or colour. Permissions are edited on the role page."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Role name" required htmlFor="role-name">
            <Input id="role-name" autoFocus value={form.name} maxLength={40} placeholder="e.g. Exam coordinator" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="What is this role for?" htmlFor="role-desc" hint="Shown to the principal when assigning roles.">
            <Textarea id="role-desc" rows={2} className="min-h-0" maxLength={200} value={form.description} placeholder="e.g. Creates exams, date sheets and publishes results." onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Colour">
            <div className="flex flex-wrap gap-2">
              {ROLE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm({ ...form, color: c })}
                  className={cn("flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-popover transition hover:scale-110", form.color === c && "ring-2")}
                  style={{ background: c, ["--tw-ring-color" as string]: c }}
                  aria-label={`Colour ${c}`}
                  aria-pressed={form.color === c}
                >
                  {form.color === c && <Check className="size-4 text-white" />}
                </button>
              ))}
            </div>
          </Field>
          {mode === "create" && !copyFrom && roles.length > 0 && (
            <Field label="Start from" htmlFor="role-copy" hint="Copying saves time — you can still change every permission.">
              <Select id="role-copy" value={form.copyFromRoleId} onChange={(e) => setForm({ ...form, copyFromRoleId: e.target.value })}>
                <option value="">Blank role (no permissions)</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    Copy of {r.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              {mode === "create" ? "Create role" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewRoleButton({ roles, variant = "default", className, children }: { roles: RoleLite[]; variant?: "default" | "outline"; className?: string; children?: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)}>
        {children ?? (
          <>
            <Plus /> New role
          </>
        )}
      </Button>
      <RoleFormDialog open={open} onOpenChange={setOpen} mode="create" roles={roles} />
    </>
  );
}

/** Dashed "add a custom role" tile at the end of the role grid. */
export function NewRoleTile({ roles }: { roles: RoleLite[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition hover:border-primary/50 hover:bg-primary/[0.03]"
      >
        <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:scale-110">
          <Plus className="size-5" />
        </span>
        <span>
          <span className="block font-semibold">Add a custom role</span>
          <span className="mt-1 block text-sm text-muted-foreground">e.g. Exam coordinator, Transport in-charge</span>
        </span>
      </button>
      <RoleFormDialog open={open} onOpenChange={setOpen} mode="create" roles={roles} />
    </>
  );
}

/* ---------------------------------------------------------------- menu */

export function RoleActionsMenu({ role, roles, showEditLink = true }: { role: RoleLite; roles: RoleLite[]; showEditLink?: boolean }) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<null | "edit" | "duplicate" | "delete">(null);
  const [pending, start] = React.useTransition();

  const remove = () =>
    start(async () => {
      const res = await deleteRoleAction(role.id);
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      toast.success(`Role “${role.name}” deleted`);
      setDialog(null);
      router.push("/admin/roles");
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${role.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {showEditLink && (
            <DropdownMenuItem asChild>
              <Link href={`/admin/roles/${role.id}`}>
                <SlidersHorizontal /> Edit permissions
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Rename &amp; colour
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("duplicate")}>
            <Copy /> Duplicate
          </DropdownMenuItem>
          {!role.isSystem && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" onSelect={() => setDialog("delete")}>
                <Trash2 /> Delete role
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <RoleFormDialog open={dialog === "edit"} onOpenChange={(o) => setDialog(o ? "edit" : null)} mode="edit" role={role} />
      <RoleFormDialog open={dialog === "duplicate"} onOpenChange={(o) => setDialog(o ? "duplicate" : null)} mode="create" roles={roles} copyFrom={role} />
      <Dialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete “{role.name}”?</DialogTitle>
            <DialogDescription>
              {role.memberCount
                ? `${role.memberCount} ${role.memberCount === 1 ? "person loses" : "people lose"} the permissions from this role straight away. Their other roles stay.`
                : "No one has this role yet. This can't be undone."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Keep role
            </Button>
            <Button variant="destructive" loading={pending} onClick={remove}>
              Delete role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
