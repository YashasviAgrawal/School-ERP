"use client";
import * as React from "react";
import { KeyRound, Plus, UsersRound } from "lucide-react";
import { FirstAdmin, formatPhone, type IssuedCredentials, type PlatformSchoolDetail, type SchoolAdmin } from "@erp/contracts";
import {
  Avatar,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { Note } from "../bits";
import { CredentialsCard } from "../credentials";
import { ErrorState, ListSkeleton } from "../page-state";
import { ReasonBar } from "../reason";
import { OpenWithReason, useVisitData, type VisitReasonApi } from "./visit-data";

export function SchoolAdmins({ school, visit }: { school: PlatformSchoolDetail; visit: VisitReasonApi }) {
  const { is } = useSession();
  const canChange = is("super_admin", "onboarding");
  const { data, error, reload, opened } = useVisitData<SchoolAdmin[]>(`/platform/schools/${school.id}/admins`, visit);
  const [adding, setAdding] = React.useState(false);
  const [issued, setIssued] = React.useState<IssuedCredentials | null>(null);
  const [resetting, setResetting] = React.useState<SchoolAdmin | null>(null);

  if (!opened)
    return (
      <OpenWithReason
        icon={UsersRound}
        title="The school's admins"
        description="Who runs the school's admin panel, whether they have signed in, and a password reset when they are locked out. Opening it is logged for the school."
        visit={visit}
      />
    );

  return (
    <div className="space-y-4">
      <ReasonBar reason={visit.reason!} onChange={() => void visit.change()} />
      {issued && (
        <div className="space-y-2">
          <Note tone="success" title="New sign-in details">
            Pass these on now. The password isn&apos;t shown again.
          </Note>
          <CredentialsCard credentials={issued} schoolName={school.name} adminUrl={school.adminUrl} />
          <div className="text-right">
            <Button variant="ghost" size="sm" onClick={() => setIssued(null)}>
              Done
            </Button>
          </div>
        </div>
      )}
      <Card>
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>School admins</CardTitle>
            <CardDescription className="mt-1">
              They manage the school&apos;s roles, staff and settings. Other staff are added by them, in the admin panel.
            </CardDescription>
          </div>
          {canChange && (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus /> Add an admin
            </Button>
          )}
        </CardHeader>
        <CardContent className="pt-0">
          {error && !data ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data ? (
            <ListSkeleton rows={2} />
          ) : (
            <ul className="divide-y">
              {data.map((a) => (
                <li key={a.membershipId} className="flex flex-wrap items-center gap-3 py-3">
                  <Avatar name={a.name} className="size-9" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {a.name}
                      {a.status === "suspended" && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Switched off</span>}
                      {a.mustChangePassword && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">Temporary password</span>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[a.email, formatPhone(a.phone)].filter(Boolean).join(" · ")} ·{" "}
                      {a.lastLoginAt ? `signed in ${timeAgo(a.lastLoginAt).toLowerCase()}` : "never signed in"}
                    </div>
                  </div>
                  {canChange && (
                    <Button size="sm" variant="outline" onClick={() => setResetting(a)}>
                      <KeyRound /> Reset password
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <AddAdminDialog
        open={adding}
        school={school}
        visit={visit}
        onClose={() => setAdding(false)}
        onAdded={(c) => {
          setIssued(c);
          reload();
        }}
      />
      <ResetDialog
        admin={resetting}
        school={school}
        visit={visit}
        onClose={() => setResetting(null)}
        onReset={(c) => {
          setIssued(c);
          reload();
        }}
      />
    </div>
  );
}

function AddAdminDialog({
  open,
  school,
  visit,
  onClose,
  onAdded,
}: {
  open: boolean;
  school: PlatformSchoolDetail;
  visit: VisitReasonApi;
  onClose: () => void;
  onAdded: (c: IssuedCredentials) => void;
}) {
  const [v, setV] = React.useState({ name: "", email: "", phone: "" });
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [last, setLast] = React.useState(open);
  if (open !== last) {
    setLast(open);
    if (open) {
      setV({ name: "", email: "", phone: "" });
      setError(null);
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = FirstAdmin.safeParse(v);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the details.");
    setBusy(true);
    try {
      const r = await visit.withReason((headers) => api.post<IssuedCredentials>(`/platform/schools/${school.id}/admins`, v, { headers }));
      if (r) {
        onAdded(r);
        onClose();
        toast.success(`${r.name} added as School admin`);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Add a school admin</DialogTitle>
            <DialogDescription>Someone with an account elsewhere keeps their password; anyone new gets a temporary one.</DialogDescription>
          </DialogHeader>
          <Field label="Name">
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Email">
            <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
          </Field>
          <Field label="Mobile number" hint="Either is enough to sign in.">
            <Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} inputMode="tel" />
          </Field>
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Add admin
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetDialog({
  admin,
  school,
  visit,
  onClose,
  onReset,
}: {
  admin: SchoolAdmin | null;
  school: PlatformSchoolDetail;
  visit: VisitReasonApi;
  onClose: () => void;
  onReset: (c: IssuedCredentials) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const reset = async () => {
    if (!admin) return;
    setBusy(true);
    try {
      const r = await visit.withReason((headers) =>
        api.post<IssuedCredentials>(`/platform/schools/${school.id}/admins/${admin.membershipId}/reset-password`, {}, { headers }),
      );
      if (r) {
        onReset(r);
        onClose();
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(admin)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset {admin?.name.split(" ")[0]}&apos;s password?</DialogTitle>
          <DialogDescription>
            They get a temporary password to change at their next sign-in, and are signed out of {school.name} on every device. Only do this when you are sure
            it is them asking.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void reset()} loading={busy}>
            Reset password
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
