"use client";
import * as React from "react";
import { ROLE_COLORS, type RoleSummary } from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea } from "@erp/ui";
import { ColorPicker, Note } from "../bits";

export type RoleFormValue = { name: string; description: string; color: string; copyFrom?: string };

/** Name, description and colour of a role; for a new role also "start from". */
export function RoleFormDialog({
  open,
  onOpenChange,
  title,
  description,
  initial,
  copyOptions,
  submitLabel,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  initial: RoleFormValue;
  copyOptions?: RoleSummary[];
  submitLabel: string;
  onSubmit: (v: RoleFormValue) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* the form mounts with the dialog, so it starts fresh each time */}
        <RoleForm
          title={title}
          description={description}
          initial={initial}
          copyOptions={copyOptions}
          submitLabel={submitLabel}
          onSubmit={onSubmit}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function RoleForm({
  title,
  description,
  initial,
  copyOptions,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  initial: RoleFormValue;
  copyOptions?: RoleSummary[];
  submitLabel: string;
  onSubmit: (v: RoleFormValue) => Promise<void>;
  onClose: () => void;
}) {
  const [v, setV] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (v.name.trim().length < 2) return setError("Give the role a name (at least 2 letters).");
    setBusy(true);
    setError(null);
    try {
      await onSubmit(v);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="mt-5 space-y-4">
        <Field label="Name" required>
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Exam coordinator" maxLength={40} autoFocus />
        </Field>
        <Field label="What this role is for" hint="Optional. Helps the next admin understand it.">
          <Textarea
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
            rows={2}
            maxLength={200}
            placeholder="Sets exam dates and checks marks before they go to parents."
          />
        </Field>
        <Field label="Colour" htmlFor="role-color">
          <ColorPicker value={v.color} onChange={(color) => setV({ ...v, color })} colors={ROLE_COLORS} />
        </Field>
        {copyOptions && (
          <Field label="Start from" hint="Copy the permissions of a role you already have, then adjust them.">
            <Select value={v.copyFrom ?? ""} onChange={(e) => setV({ ...v, copyFrom: e.target.value || undefined })}>
              <option value="">Nothing: I&apos;ll choose the permissions</option>
              {copyOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.permissionCount} permissions)
                </option>
              ))}
            </Select>
          </Field>
        )}
        {error && <Note tone="danger">{error}</Note>}
      </div>
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
