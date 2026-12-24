"use client";
import * as React from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, Lock, MessageSquareText, UserPlus } from "lucide-react";
import { AddStaff, formatPhone, type AddStaffResult, type StaffRoleOption } from "@erp/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Tooltip,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { apiFieldErrors, check, orUndef, type FieldErrors } from "@/lib/forms";
import { Note } from "../bits";
import { emptyProfile, PersonalFields, profileBody, WorkFields, type ProfileDraft } from "./staff-form";

/** Add a member of staff: their sign-in, role and profile in one go. */
export function AddStaffDialog({
  open,
  onOpenChange,
  roles,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  roles: StaffRoleOption[];
  onAdded: (r: AddStaffResult) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {/* mounts with the dialog, so every opening starts empty */}
        <AddStaffForm roles={roles} onAdded={onAdded} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function defaultRole(roles: StaffRoleOption[]) {
  const giveable = roles.filter((r) => r.mayGive);
  return (giveable.find((r) => r.key === "teacher") ?? giveable[0])?.id ?? "";
}

function AddStaffForm({ roles, onAdded, onClose }: { roles: StaffRoleOption[]; onAdded: (r: AddStaffResult) => void; onClose: () => void }) {
  const [v, setV] = React.useState(() => ({ name: "", phone: "", email: "", roleId: defaultRole(roles) }));
  const [p, setP] = React.useState<ProfileDraft>(emptyProfile);
  const [more, setMore] = React.useState(false);
  const [attempted, setAttempted] = React.useState(false);
  const [serverErrors, setServerErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<AddStaffResult | null>(null);

  const edited = () => {
    setServerErrors({});
    setServerError(null);
  };
  const setField = (k: keyof typeof v, value: string) => {
    edited();
    setV((x) => ({ ...x, [k]: value }));
  };
  const setProfile = (k: keyof ProfileDraft, value: string) => {
    edited();
    setP((x) => ({ ...x, [k]: value }));
  };

  const body = { name: v.name, phone: orUndef(v.phone), email: orUndef(v.email), roleId: v.roleId, ...profileBody(p) };
  const checked = check(AddStaff, body);
  const errors = attempted && !checked.ok ? checked.errors : serverErrors;
  const error = attempted && !checked.ok ? null : serverError;
  // a mistake in a folded field opens the fold, so it isn't hidden
  const hiddenError = !more && ["gender", "dateOfBirth", "qualification", "address"].some((k) => errors[k]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    if (!checked.ok) {
      if (hiddenError) setMore(true);
      return;
    }
    setBusy(true);
    try {
      const r = await api.post<AddStaffResult>("/staff", body);
      onAdded(r);
      setDone(r);
    } catch (err) {
      setServerErrors(apiFieldErrors(err) ?? {});
      setServerError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) return <Added r={done} onClose={onClose} />;

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle>Add staff</DialogTitle>
        <DialogDescription>They sign in with their mobile number by SMS code, or with their email and a first password.</DialogDescription>
      </DialogHeader>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.name} className="sm:col-span-2">
          <Input
            value={v.name}
            onChange={(e) => setField("name", e.target.value)}
            placeholder="e.g. Neha Kapoor"
            autoFocus
            maxLength={80}
            aria-label="Full name"
          />
        </Field>
        <Field label="Mobile number" error={errors.phone} hint="To sign in with an SMS code">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">+91</span>
            <Input
              value={v.phone}
              onChange={(e) => setField("phone", e.target.value.replace(/[^\d\s+]/g, "").slice(0, 14))}
              inputMode="tel"
              placeholder="98100 00001"
              className="pl-11"
              aria-invalid={Boolean(errors.phone)}
              aria-label="Mobile number"
            />
          </div>
        </Field>
        <Field label="Email" error={errors.email} hint="Optional with a mobile number">
          <Input type="email" value={v.email} onChange={(e) => setField("email", e.target.value)} placeholder="neha@school.in" aria-label="Email" />
        </Field>
      </div>

      <fieldset className="mt-5">
        <legend className="mb-2 text-sm font-medium">
          Role <span className="text-danger">*</span>
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Role">
          {roles.map((r) => {
            const picked = v.roleId === r.id;
            const card = (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={picked}
                aria-disabled={!r.mayGive}
                onClick={() => r.mayGive && setField("roleId", r.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition",
                  picked ? "border-primary-ink bg-primary/5 ring-4 ring-primary-ink/10" : "hover:border-primary-ink/30 hover:bg-muted/50",
                  !r.mayGive && "cursor-not-allowed opacity-55 hover:border-border hover:bg-transparent",
                )}
              >
                <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {r.name}
                    {!r.mayGive && <Lock className="size-3 text-muted-foreground" />}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{r.description || pluralize(r.count, "person", "people")}</span>
                </span>
                {picked && <Check className="size-4 shrink-0 text-primary-ink" />}
              </button>
            );
            return r.mayGive ? (
              card
            ) : (
              <Tooltip key={r.id} content="This role can do things you can't. Someone who manages roles can give it.">
                {card}
              </Tooltip>
            );
          })}
        </div>
        {errors.roleId && <p className="mt-1.5 text-xs text-danger">{errors.roleId}</p>}
      </fieldset>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <WorkFields d={p} set={setProfile} errors={errors} />
      </div>

      <button
        type="button"
        onClick={() => setMore((m) => !m)}
        className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary-ink hover:underline"
        aria-expanded={more}
      >
        <ChevronDown className={cn("size-4 transition", more && "rotate-180")} />
        {more ? "Fewer details" : "Personal details (optional)"}
      </button>
      {more && (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <PersonalFields d={p} set={setProfile} errors={errors} />
        </div>
      )}

      {error && (
        <Note tone="danger" className="mt-4">
          {error}
        </Note>
      )}
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          <UserPlus /> Add to staff
        </Button>
      </DialogFooter>
    </form>
  );
}

/** What to tell the new person: nothing for an SMS sign-in, or their email and first password, shown this once. */
function Added({ r, onClose }: { r: AddStaffResult; onClose: () => void }) {
  const s = r.staff;
  const login = s.email ?? "";
  const copy = () => {
    void navigator.clipboard?.writeText(
      `Sign in at ${window.location.origin}\nEmail: ${login}\nFirst password: ${r.temporaryPassword}\nYou'll be asked to choose your own password.`,
    );
    toast.success("Copied");
  };
  return (
    <>
      <DialogHeader>
        <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
          <Check className="size-5" />
        </div>
        <DialogTitle>{s.name} is on the staff</DialogTitle>
        <DialogDescription>
          As {s.role.name}
          {s.designation ? `, ${s.designation}` : ""}.
        </DialogDescription>
      </DialogHeader>

      {r.temporaryPassword ? (
        <>
          <div className="mt-5 space-y-2 rounded-xl border bg-muted/40 p-4 font-mono text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Email</span>
              <span className="truncate">{login}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">First password</span>
              <span>{r.temporaryPassword}</span>
            </div>
          </div>
          <Note tone="warning" className="mt-3">
            Shown only now. Give it to them in person or on WhatsApp; they choose their own password when they first sign in.
          </Note>
        </>
      ) : (
        <Note tone="info" className="mt-5" title={r.existingPerson ? "Already has an account" : "Nothing to share"}>
          {r.existingPerson ? (
            "They already sign in here as a parent, or at another school. They keep their sign-in and now see this school as staff too."
          ) : (
            <span className="inline-flex items-start gap-1.5">
              <MessageSquareText className="mt-0.5 size-4 shrink-0" />
              They sign in with an SMS code sent to +91 {formatPhone(s.phone)}.
            </span>
          )}
        </Note>
      )}

      <DialogFooter className="mt-6">
        {r.temporaryPassword && (
          <Button variant="outline" onClick={copy}>
            <Copy /> Copy
          </Button>
        )}
        <Button variant={r.temporaryPassword ? "outline" : "ghost"} asChild>
          <Link href={`/staff/${s.membershipId}`}>Open the profile</Link>
        </Button>
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </>
  );
}
