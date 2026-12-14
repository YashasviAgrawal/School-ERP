"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck, ShieldPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar } from "@/components/ui/misc";
import { Field, Select } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BulkBar, ExportPicked, useSelection } from "@/components/common/bulk";
import { RolePill } from "@/components/rbac/role-bits";
import { addRoleToStaffAction } from "@/server/core/people/actions";
import { fmtRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type StaffCardRow = {
  id: string;
  name: string;
  photo: string | null;
  designation: string | null;
  department: string | null;
  roles: { id: string; name: string; color: string }[];
  classTeacherOf: string[];
  subjects: string[];
  lastLoginAt: string | null;
};
type RoleOption = { id: string; name: string; color: string };

/** Staff cards with selection for bulk Export and "Add a role". */
export function StaffGrid({ rows, roles, canAssignRoles, exportHref }: { rows: StaffCardRow[]; roles: RoleOption[]; canAssignRoles: boolean; exportHref: string }) {
  const sel = useSelection(rows);
  const [roleOpen, setRoleOpen] = React.useState(false);
  const picking = sel.selected.size > 0;

  return (
    <>
      <div className="mb-2 flex items-center justify-end">
        <Button size="sm" variant="ghost" onClick={sel.toggleAll} className="text-muted-foreground">
          <CheckCheck /> {sel.all ? "Clear selection" : "Select all"}
        </Button>
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="staff-grid">
        {rows.map((s) => {
          const on = sel.selected.has(s.id);
          return (
            <li key={s.id} className="group relative">
              <Link
                href={`/admin/staff/${s.id}`}
                className={cn(
                  "flex h-full flex-col rounded-2xl border bg-card p-4 shadow-soft transition hover:border-primary/40 hover:shadow-lifted",
                  on && "border-primary/50 bg-primary/5 ring-1 ring-primary/30",
                )}
              >
                <div className="flex items-start gap-3 pr-7">
                  <Avatar name={s.name} src={s.photo} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold group-hover:text-primary">{s.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {s.designation}
                      {s.department ? ` · ${s.department}` : ""}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {s.roles.length ? s.roles.map((r) => <RolePill key={r.id} name={r.name} color={r.color} />) : <span className="text-xs text-warning">No role — can’t do anything yet</span>}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs text-muted-foreground">
                  {s.classTeacherOf.length > 0 && <span className="font-medium text-foreground">Class teacher {s.classTeacherOf.join(", ")}</span>}
                  {s.subjects.length > 0 && (
                    <span>
                      {s.subjects.slice(0, 3).join(", ")}
                      {s.subjects.length > 3 ? ` +${s.subjects.length - 3}` : ""}
                    </span>
                  )}
                  <span className="ml-auto inline-flex items-center gap-1.5">
                    <span className={cn("size-1.5 rounded-full", s.lastLoginAt ? "bg-success" : "bg-muted-foreground/40")} />
                    {s.lastLoginAt ? `Seen ${fmtRelative(s.lastLoginAt)}` : "Not signed in yet"}
                  </span>
                </div>
              </Link>
              <Checkbox
                aria-label={`Select ${s.name}`}
                checked={on}
                onCheckedChange={() => sel.toggle(s.id)}
                className={cn("absolute top-4 right-4 transition-opacity", picking || on ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}
              />
            </li>
          );
        })}
      </ul>

      <BulkBar count={sel.selected.size} onClear={sel.clear}>
        <ExportPicked href={exportHref} ids={sel.ids} />
        {canAssignRoles && (
          <Button size="sm" onClick={() => setRoleOpen(true)}>
            <ShieldPlus /> Add a role
          </Button>
        )}
      </BulkBar>

      {canAssignRoles && <AddRoleDialog open={roleOpen} onOpenChange={setRoleOpen} staff={sel.picked} roles={roles} onDone={sel.clear} />}
    </>
  );
}

function AddRoleDialog({ open, onOpenChange, staff, roles, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; staff: StaffCardRow[]; roles: RoleOption[]; onDone: () => void }) {
  const router = useRouter();
  const [roleId, setRoleId] = React.useState("");
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const who = staff.length === 1 ? staff[0].name : `${staff.length} people`;
  const role = roles.find((r) => r.id === roleId);
  const already = role ? staff.filter((s) => s.roles.some((r) => r.id === role.id)).length : 0;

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
          <DialogTitle>Add a role to {who}</DialogTitle>
          <DialogDescription>Their other roles stay as they are. What each role allows is set under Roles &amp; permissions.</DialogDescription>
        </DialogHeader>
        <Field label="Role">
          <Select value={roleId} onChange={(e) => setRoleId(e.target.value)} aria-label="Role">
            <option value="">Choose…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        {role && already > 0 && (
          <p className="text-sm text-muted-foreground">
            {already === staff.length ? `Everyone chosen already has ${role.name}.` : `${already} of them already ${already === 1 ? "has" : "have"} ${role.name}; the rest get it.`}
          </p>
        )}
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!roleId || already === staff.length}
            onClick={() =>
              start(async () => {
                const res = await addRoleToStaffAction(
                  staff.map((s) => s.id),
                  roleId,
                );
                if (!res.ok) return void setError(res.error.message);
                toast.success(`${res.data.role} added to ${res.data.added} ${res.data.added === 1 ? "person" : "people"}`);
                onOpenChange(false);
                setRoleId("");
                onDone();
                router.refresh();
              })
            }
          >
            Add role
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
