"use client";
import * as React from "react";
import { KeyRound, Plus, Search, UsersRound } from "lucide-react";
import { FirstAdmin, PersonLookup, formatPhone, type IssuedCredentials, type PlatformSchoolDetail, type SchoolAdmin, type SchoolPerson } from "@erp/contracts";
import {
  Avatar,
  Badge,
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
  const [resetting, setResetting] = React.useState<Resetting | null>(null);
  const [resetPeople, setResetPeople] = React.useState<string[]>([]);

  if (!opened)
    return (
      <OpenWithReason
        icon={UsersRound}
        title="The school's admins"
        description="Who runs the school's admin panel, and a password reset for an admin or any member of staff who is locked out. Opening it is logged for the school."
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
                    <Button size="sm" variant="outline" onClick={() => setResetting({ ...a, kind: "admins", otherSchools: [] })}>
                      <KeyRound /> Reset password
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <FindStaff school={school} justReset={resetPeople} visit={visit} canChange={canChange} onReset={(p) => setResetting({ ...p, kind: "people" })} />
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
        person={resetting}
        school={school}
        visit={visit}
        onClose={() => setResetting(null)}
        onReset={(c) => {
          setIssued(c);
          if (resetting?.kind === "people") setResetPeople((ids) => [...ids, resetting.membershipId]);
          else reload();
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

/** Whose password is being reset, and from which list. */
type Resetting = Pick<SchoolPerson, "membershipId" | "name" | "otherSchools"> & { kind: "admins" | "people" };

/** "A", "A and B", "A, B and C" */
const listOf = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * Anyone else on the school's staff who can't sign in: found by name, email
 * or mobile number (each search is a logged visit), then a reset after
 * checking it's them on the call.
 */
function FindStaff({
  school,
  justReset,
  visit,
  canChange,
  onReset,
}: {
  school: PlatformSchoolDetail;
  /** reset since the search, so they now have a temporary password */
  justReset: string[];
  visit: VisitReasonApi;
  canChange: boolean;
  onReset: (p: SchoolPerson) => void;
}) {
  const [q, setQ] = React.useState("");
  const [result, setResult] = React.useState<{ q: string; people: SchoolPerson[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = PersonLookup.safeParse({ q });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Type a name, email or mobile number.");
    setError(null);
    setBusy(true);
    try {
      const people = await visit.withReason((headers) =>
        api.get<SchoolPerson[]>(`/platform/schools/${school.id}/people?q=${encodeURIComponent(parsed.data.q)}`, { headers }),
      );
      if (people) setResult({ q: parsed.data.q, people });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Someone else can&apos;t sign in</CardTitle>
        <CardDescription className="mt-1">
          Find a member of staff by name, email or mobile number. Students get their sign-in from the school office, and parents sign in with a code sent to
          their phone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <form onSubmit={search} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, email or mobile number"
              className="pl-9"
              aria-label="Find a member of staff"
            />
          </div>
          <Button type="submit" variant="outline" loading={busy}>
            Find
          </Button>
        </form>
        {error && <Note tone="danger">{error}</Note>}
        {result &&
          (result.people.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              No one on the staff matches &ldquo;{result.q}&rdquo;. Check the spelling, or try their mobile number.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {result.people.map((p) => (
                <li key={p.membershipId} className="flex flex-wrap items-center gap-3 px-3 py-3">
                  <Avatar name={p.name} className="size-9" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {p.name}
                      <Badge tone="outline">{p.role}</Badge>
                      {p.status === "suspended" && <Badge>Switched off</Badge>}
                      {(p.mustChangePassword || justReset.includes(p.membershipId)) && <Badge tone="warning">Temporary password</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[p.email, formatPhone(p.phone)].filter(Boolean).join(" · ") || "No email or mobile number"} ·{" "}
                      {p.lastLoginAt ? `signed in ${timeAgo(p.lastLoginAt).toLowerCase()}` : "never signed in"}
                    </div>
                    {p.otherSchools.length > 0 && (
                      <div className="mt-0.5 text-xs text-info">Also signs in at {listOf(p.otherSchools)}, with the same password</div>
                    )}
                  </div>
                  {canChange && (
                    <Button size="sm" variant="outline" onClick={() => onReset(p)}>
                      <KeyRound /> Reset password
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ))}
      </CardContent>
    </Card>
  );
}

function ResetDialog({
  person,
  school,
  visit,
  onClose,
  onReset,
}: {
  person: Resetting | null;
  school: PlatformSchoolDetail;
  visit: VisitReasonApi;
  onClose: () => void;
  onReset: (c: IssuedCredentials) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const reset = async () => {
    if (!person) return;
    setBusy(true);
    try {
      const r = await visit.withReason((headers) =>
        api.post<IssuedCredentials>(`/platform/schools/${school.id}/${person.kind}/${person.membershipId}/reset-password`, {}, { headers }),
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
  const everywhere = listOf([school.name, ...(person?.otherSchools ?? [])]);
  return (
    <Dialog open={Boolean(person)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset {person?.name.split(" ")[0]}&apos;s password?</DialogTitle>
          <DialogDescription>
            They get a temporary password to change at their next sign-in, and are signed out of {everywhere} on every device. Only do this when you are sure it
            is them asking.
          </DialogDescription>
        </DialogHeader>
        {person && person.otherSchools.length > 0 && (
          <Note tone="info" title="One password for every school">
            {person.name} also signs in at {listOf(person.otherSchools)}. The new password works there too, and their audit logs record the sign-out.
          </Note>
        )}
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
