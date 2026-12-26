"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Ban,
  Check,
  Clock3,
  Copy,
  KeyRound,
  LogOut,
  MessageSquareLock,
  MonitorSmartphone,
  MoreHorizontal,
  RotateCcw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  IDLE_MINUTES,
  formatPhone,
  idleLabel,
  normalizePhone,
  type AddMemberResult,
  type MemberPassword,
  type RoleSummary,
  type SignInSettings,
  type SignInSettingsView,
  type TeamMember,
} from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Switch,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note, RoleBadge } from "../bits";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";

type Audience = "staff" | "parent" | "student";
const AUDIENCES: { v: Audience; label: string }[] = [
  { v: "staff", label: "Staff" },
  { v: "parent", label: "Parents" },
  { v: "student", label: "Students" },
];

export function TeamPage() {
  return (
    <RequirePermission permission="roles.manage">
      <Team />
    </RequirePermission>
  );
}

function Team() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const session = useSession();
  const roleId = params.get("roleId") ?? "";
  const [audience, setAudience] = React.useState<Audience>("staff");
  const [typed, setTyped] = React.useState("");
  const [q, setQ] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [changing, setChanging] = React.useState<TeamMember | null>(null);
  const [confirm, setConfirm] = React.useState<{ member: TeamMember; kind: "suspend" | "sign_out" | "password" } | null>(null);
  const [issued, setIssued] = React.useState<{ member: TeamMember; result: MemberPassword } | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const roles = useApi<RoleSummary[]>("/roles");
  const staffRoles = roles.data?.filter((r) => r.audience === "staff") ?? [];
  const list = useApi<TeamMember[]>("/team", { audience, q, roleId: audience === "staff" ? roleId || undefined : undefined });

  const setRole = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set("roleId", id);
    else next.delete("roleId");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`);
  };

  const update = async (m: TeamMember, body: { roleId?: string; status?: "active" | "suspended" }, done: string) => {
    try {
      const out = await api.patch<TeamMember>(`/team/${m.membershipId}`, body);
      list.setData((rows) => rows?.map((r) => (r.membershipId === out.membershipId ? out : r)));
      toast.success(done);
      void roles.reload();
      if (out.isYou) await session.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const rows = list.data ?? [];
  const active = rows.filter((r) => r.status === "active").length;

  return (
    <div>
      <PageHeader
        eyebrow="Settings"
        title="Team access"
        description="Who can sign in, and with which role. Teachers use the same account on the app."
        actions={
          <Button onClick={() => setAdding(true)} disabled={!roles.data}>
            <UserPlus /> Add a person
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-4 md:flex-row md:items-center">
          <div className="inline-flex rounded-lg bg-muted p-1" role="tablist" aria-label="Who">
            {AUDIENCES.map((a) => (
              <button
                key={a.v}
                type="button"
                role="tab"
                aria-selected={audience === a.v}
                onClick={() => setAudience(a.v)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition",
                  audience === a.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Search by name, email or mobile"
              className="pl-9"
              aria-label="Search people"
            />
          </div>
          {audience === "staff" && (
            <Select value={roleId} onChange={(e) => setRole(e.target.value)} className="md:w-52" aria-label="Filter by role">
              <option value="">All roles</option>
              {staffRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )}
        </div>

        {audience !== "staff" && (
          <div className="border-b bg-muted/30 px-5 py-2.5 text-[13px] text-muted-foreground">
            {audience === "parent"
              ? "Parents get app access when they are added to a student's record, and sign in with an SMS code to that number."
              : "Students get their own app sign-in from App sign-in on their profile, where a forgotten password is replaced too."}{" "}
            Here you can see who has signed in, and sign out a lost phone.
          </div>
        )}

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <ListSkeleton className="p-4" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={q || roleId ? "Nobody matches" : `No ${AUDIENCES.find((a) => a.v === audience)!.label.toLowerCase()} yet`}
            description={
              q || roleId
                ? "Try another name, or clear the role filter."
                : audience === "staff"
                  ? "Add the people who run the school office."
                  : "They appear here once admissions are set up."
            }
            action={
              audience === "staff" && !q && !roleId ? (
                <Button onClick={() => setAdding(true)}>
                  <UserPlus /> Add a person
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Person</TH>
                <TH>Role</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">Last active</TH>
                <TH className="hidden lg:table-cell">Devices</TH>
                <TH className="w-12">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((m) => (
                <TR key={m.membershipId} className={cn(m.status === "suspended" && "opacity-70")}>
                  <TD>
                    <div className="flex items-center gap-3">
                      <Avatar name={m.name} size={36} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-medium">
                          <span className="truncate">{m.name}</span>
                          {m.isYou && <Badge tone="primary">You</Badge>}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[m.email, formatPhone(m.phone)].filter(Boolean).join(" · ") || "No contact yet"}
                        </div>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <RoleBadge name={m.role.name} color={m.role.color} />
                  </TD>
                  <TD>
                    {m.status === "active" ? (
                      <Badge tone="success" dot>
                        Active
                      </Badge>
                    ) : (
                      <Badge tone="danger" dot>
                        Suspended
                      </Badge>
                    )}
                  </TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{timeAgo(m.lastSeenAt)}</TD>
                  <TD className="hidden lg:table-cell">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <MonitorSmartphone className="size-4" /> {m.devices}
                    </span>
                  </TD>
                  <TD>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        {audience === "staff" && (
                          <DropdownMenuItem onSelect={() => setChanging(m)}>
                            <ShieldCheck /> Change role
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem disabled={m.devices === 0} onSelect={() => setConfirm({ member: m, kind: "sign_out" })}>
                          <LogOut /> Sign out on every device
                        </DropdownMenuItem>
                        {audience === "staff" && (
                          <DropdownMenuItem disabled={m.isYou} onSelect={() => setConfirm({ member: m, kind: "password" })}>
                            <KeyRound /> Set a new password
                          </DropdownMenuItem>
                        )}
                        {audience === "staff" && (
                          <>
                            <DropdownMenuSeparator />
                            {m.status === "active" ? (
                              <DropdownMenuItem tone="danger" disabled={m.isYou} onSelect={() => setConfirm({ member: m, kind: "suspend" })}>
                                <Ban /> Suspend access
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => void update(m, { status: "active" }, `${m.name} can sign in again`)}>
                                <RotateCcw /> Restore access
                              </DropdownMenuItem>
                            )}
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {rows.length > 0 && (
          <div className="border-t px-5 py-3 text-xs text-muted-foreground">
            {pluralize(rows.length, "person", "people")} · {active} active
          </div>
        )}
      </Card>

      <IdleCard />
      <CodeCard />

      <AddPersonDialog
        open={adding}
        onOpenChange={setAdding}
        roles={staffRoles}
        defaultRoleId={roleId}
        onAdded={(r) => {
          if (audience === "staff") list.setData((rows) => [...(rows ?? []), r.member].sort((a, b) => a.name.localeCompare(b.name)));
          void roles.reload();
        }}
      />

      <ChangeRoleDialog
        member={changing}
        roles={staffRoles}
        onOpenChange={(v) => !v && setChanging(null)}
        onSave={async (m, id) => {
          const role = staffRoles.find((r) => r.id === id);
          await update(m, { roleId: id }, `${m.name} is now ${role?.name ?? "updated"}`);
          setChanging(null);
        }}
      />

      <Dialog open={Boolean(confirm)} onOpenChange={(v) => !v && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          {confirm && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {confirm.kind === "suspend"
                    ? `Suspend ${confirm.member.name}?`
                    : confirm.kind === "password"
                      ? `Set a new password for ${confirm.member.name}?`
                      : `Sign ${confirm.member.name} out everywhere?`}
                </DialogTitle>
                <DialogDescription>
                  {confirm.kind === "suspend"
                    ? "They are signed out at once and can't sign in to this school until you restore access. Nothing they did is deleted."
                    : confirm.kind === "password"
                      ? "For a forgotten password. Their old one stops working and they are signed out everywhere. You'll see a temporary password to give them, and they choose their own the next time they sign in to the admin panel."
                      : `${pluralize(confirm.member.devices, "device")} will need to sign in again. Use this for a lost or shared phone.`}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="mt-6">
                <Button variant="ghost" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button
                  variant={confirm.kind === "password" ? "default" : "destructive"}
                  onClick={async () => {
                    const { member, kind } = confirm;
                    setConfirm(null);
                    if (kind === "suspend") return update(member, { status: "suspended" }, `${member.name} is suspended`);
                    if (kind === "password") {
                      try {
                        const result = await api.post<MemberPassword>(`/team/${member.membershipId}/password`);
                        list.setData((rows) => rows?.map((r) => (r.membershipId === member.membershipId ? { ...r, devices: 0 } : r)));
                        setIssued({ member, result });
                      } catch (e) {
                        toast.error(errorMessage(e));
                      }
                      return;
                    }
                    try {
                      await api.post(`/team/${member.membershipId}/sign-out`);
                      list.setData((rows) => rows?.map((r) => (r.membershipId === member.membershipId ? { ...r, devices: 0 } : r)));
                      toast.success(`${member.name} is signed out on every device`);
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }}
                >
                  {confirm.kind === "suspend" ? "Suspend" : confirm.kind === "password" ? "Set a new password" : "Sign out"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(issued)} onOpenChange={(v) => !v && setIssued(null)}>
        <DialogContent className="sm:max-w-md">
          {issued && (
            <>
              <DialogHeader>
                <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
                  <KeyRound className="size-5" />
                </div>
                <DialogTitle>New password for {issued.member.name}</DialogTitle>
                <DialogDescription>Give it to them in person or on WhatsApp. It is shown only now; if it&apos;s lost, set another.</DialogDescription>
              </DialogHeader>
              <div className="mt-5 space-y-2 rounded-xl border bg-muted/40 p-4 font-mono text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Sign in with</span>
                  <span className="truncate">{issued.result.login}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Password</span>
                  <span>{issued.result.password}</span>
                </div>
              </div>
              <DialogFooter className="mt-6">
                <Button
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `Sign in at ${window.location.origin}\nWith: ${issued.result.login}\nPassword: ${issued.result.password}`,
                    );
                    toast.success("Copied");
                  }}
                >
                  <Copy /> Copy
                </Button>
                <Button onClick={() => setIssued(null)}>Done</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------- add person */

/** How long staff stay signed in to this panel without using it (the design asks for auto-logout when idle). */
function IdleCard() {
  const session = useSession();
  const saved = session.me?.idleMinutes ?? 30;
  // what's chosen but not saved yet; otherwise the school's setting
  const [draft, setDraft] = React.useState<number | null>(null);
  const value = draft ?? saved;
  const [busy, setBusy] = React.useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const out = await api.put<SignInSettings>("/team/sign-in-settings", { idleMinutes: value });
      await session.reload();
      setDraft(null);
      toast.success(`Staff are now signed out after ${idleLabel(out.idleMinutes)} without use`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-6 flex flex-col gap-4 p-5 md:flex-row md:items-center">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
        <Clock3 className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <h2 id="idle-title" className="text-sm font-semibold">
          Signing out when idle
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Staff are signed out of this panel after this long without use, with a minute&apos;s warning first. Shorter is safer on shared office computers.
          Teachers and parents lock the app with their own PIN.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Select value={String(value)} onChange={(e) => setDraft(Number(e.target.value))} aria-labelledby="idle-title" className="w-56">
          {IDLE_MINUTES.map((n) => (
            <option key={n} value={n}>
              After {idleLabel(n)}
              {n === 30 ? " (usual)" : ""}
            </option>
          ))}
        </Select>
        <Button onClick={() => void save()} loading={busy} disabled={value === saved}>
          Save
        </Button>
      </div>
    </Card>
  );
}

/** The admin panel's second sign-in step: a code by SMS after the password. */
function CodeCard() {
  const { data, setData } = useApi<SignInSettingsView>("/team/sign-in-settings");
  const [busy, setBusy] = React.useState(false);

  const change = async (on: boolean) => {
    setBusy(true);
    try {
      setData(await api.put<SignInSettingsView>("/team/sign-in-settings", { signInCode: on }));
      toast.success(on ? "Staff now enter a code after their password" : "The code after the password is off", {
        description: on ? "From their next sign-in. Each person can trust their own computer for 30 days." : undefined,
      });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const missing = data?.withoutMobile;
  return (
    <Card className="mt-4 p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
          <MessageSquareLock className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="code-title" className="text-sm font-semibold">
            Code after the password
          </h2>
          <p id="code-about" className="mt-0.5 text-sm text-muted-foreground">
            Staff who sign in to this panel with a password also enter a 6-digit code sent by SMS to their mobile, so a password alone isn&apos;t enough. Each
            person can trust their own computer for 30 days. The app is not affected.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium tabular-nums">{data ? (data.signInCode ? "On" : "Off") : ""}</span>
          <Switch
            checked={data?.signInCode ?? false}
            disabled={!data || busy}
            onCheckedChange={(v) => void change(v)}
            aria-labelledby="code-title"
            aria-describedby="code-about"
          />
        </div>
      </div>
      {data?.signInCode && missing && missing.count > 0 && (
        <Note tone="warning" className="mt-4" title={`${pluralize(missing.count, "person has", "people have")} no mobile number`}>
          They can&apos;t get the code, so they still sign in with the password alone: {missing.names.join(", ")}
          {missing.count > missing.names.length ? ` and ${missing.count - missing.names.length} more` : ""}. Add a mobile number to their staff profile.
        </Note>
      )}
    </Card>
  );
}

function AddPersonDialog({
  open,
  onOpenChange,
  roles,
  defaultRoleId,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  roles: RoleSummary[];
  defaultRoleId: string;
  onAdded: (r: AddMemberResult) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* mounts with the dialog, so every opening starts with an empty form */}
        <AddPersonForm roles={roles} defaultRoleId={defaultRoleId} onAdded={onAdded} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AddPersonForm({
  roles,
  defaultRoleId,
  onAdded,
  onClose,
}: {
  roles: RoleSummary[];
  defaultRoleId: string;
  onAdded: (r: AddMemberResult) => void;
  onClose: () => void;
}) {
  const [v, setV] = React.useState(() => ({
    name: "",
    email: "",
    phone: "",
    password: "",
    roleId: defaultRoleId || roles.find((r) => r.key === "front_office")?.id || roles[0]?.id || "",
  }));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ result: AddMemberResult; login: string; password: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (v.name.trim().length < 2) return setError("Enter the person's name.");
    const phone = v.phone.trim() ? normalizePhone(v.phone) : null;
    if (v.phone.trim() && !phone) return setError("Enter a 10-digit mobile number.");
    if (!v.email.trim() && !phone) return setError("Enter an email or a mobile number, so they can sign in.");
    if (!phone && !v.password) return setError("Without a mobile number they need a first password to sign in.");
    if (!v.roleId) return setError("Pick a role.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<AddMemberResult>("/team", { name: v.name, email: v.email.trim(), phone: phone ?? "", roleId: v.roleId, password: v.password });
      onAdded(r);
      const role = roles.find((x) => x.id === v.roleId)?.name ?? "their role";
      if (r.passwordSet) setDone({ result: r, login: v.email.trim() || formatPhone(phone) || "", password: v.password });
      else {
        toast.success(
          r.existingPerson
            ? `${r.member.name} already had an account; they now have the ${role} role here.`
            : `${r.member.name} can sign in with an SMS code to their mobile.`,
        );
        onClose();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const suggest = () => {
    const words = ["Maple", "River", "Cedar", "Lotus", "Coral", "Amber", "Falcon", "Orbit"];
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    const w = words[a! % words.length]!;
    setV((x) => ({ ...x, password: `${w}@${1000 + (b! % 9000)}` }));
  };

  return (
    <>
      {done ? (
        <>
          <DialogHeader>
            <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
              <Check className="size-5" />
            </div>
            <DialogTitle>{done.result.member.name} is added</DialogTitle>
            <DialogDescription>
              Share these sign-in details with them in person or on WhatsApp. They can change the password after signing in.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-5 space-y-2 rounded-xl border bg-muted/40 p-4 font-mono text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Sign in with</span>
              <span className="truncate">{done.login}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Password</span>
              <span>{done.password}</span>
            </div>
          </div>
          <DialogFooter className="mt-6">
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(`Sign in at ${window.location.origin}\nWith: ${done.login}\nPassword: ${done.password}`);
                toast.success("Copied");
              }}
            >
              <Copy /> Copy
            </Button>
            <Button onClick={onClose}>Done</Button>
          </DialogFooter>
        </>
      ) : (
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add a person</DialogTitle>
            <DialogDescription>Give someone on your staff access to this school.</DialogDescription>
          </DialogHeader>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required className="sm:col-span-2">
              <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Neha Kapoor" autoFocus maxLength={80} />
            </Field>
            <Field label="Mobile number" hint="To sign in with an SMS code">
              <Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} inputMode="tel" placeholder="98100 00001" />
            </Field>
            <Field label="Email">
              <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} placeholder="neha@school.in" />
            </Field>
            <Field label="Role" required className="sm:col-span-2">
              <Select value={v.roleId} onChange={(e) => setV({ ...v, roleId: e.target.value })}>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="First password"
              hint="Optional with a mobile number. Letters and a number, 8 or more."
              className="sm:col-span-2"
              htmlFor="first-password"
            >
              <div className="flex gap-2">
                <Input
                  id="first-password"
                  value={v.password}
                  onChange={(e) => setV({ ...v, password: e.target.value })}
                  autoComplete="new-password"
                  className="font-mono"
                />
                <Button type="button" variant="outline" onClick={suggest}>
                  Suggest
                </Button>
              </div>
            </Field>
          </div>
          <Note tone="info" className="mt-4">
            Already has an account here as a parent, or at another school? They&apos;re added as they are; their name and password stay theirs.
          </Note>
          {error && (
            <Note tone="danger" className="mt-3">
              {error}
            </Note>
          )}
          <DialogFooter className="mt-6">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Add person
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}

/* ------------------------------------------------------------ change role */

function ChangeRoleDialog({
  member,
  roles,
  onOpenChange,
  onSave,
}: {
  member: TeamMember | null;
  roles: RoleSummary[];
  onOpenChange: (v: boolean) => void;
  onSave: (m: TeamMember, roleId: string) => Promise<void>;
}) {
  return (
    <Dialog open={Boolean(member)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {member && <ChangeRole member={member} roles={roles} onClose={() => onOpenChange(false)} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}

function ChangeRole({
  member,
  roles,
  onClose,
  onSave,
}: {
  member: TeamMember;
  roles: RoleSummary[];
  onClose: () => void;
  onSave: (m: TeamMember, roleId: string) => Promise<void>;
}) {
  const [pick, setPick] = React.useState(member.role.id);
  const [busy, setBusy] = React.useState(false);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change {member.name}&apos;s role</DialogTitle>
        <DialogDescription>The new role applies from their next click; they stay signed in.</DialogDescription>
      </DialogHeader>
      <ul className="mt-5 max-h-80 space-y-2 overflow-y-auto" role="radiogroup">
        {roles.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              role="radio"
              aria-checked={pick === r.id}
              onClick={() => setPick(r.id)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition",
                pick === r.id ? "border-primary-ink bg-primary/5 ring-4 ring-primary-ink/10" : "hover:border-primary-ink/30 hover:bg-muted/50",
              )}
            >
              <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{r.name}</div>
                <div className="truncate text-xs text-muted-foreground">{r.description || `${r.permissionCount} permissions`}</div>
              </div>
              {pick === r.id && <Check className="size-4 text-primary-ink" />}
            </button>
          </li>
        ))}
      </ul>
      <DialogFooter className="mt-6">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          loading={busy}
          disabled={pick === member.role.id}
          onClick={async () => {
            setBusy(true);
            await onSave(member, pick);
            setBusy(false);
          }}
        >
          Change role
        </Button>
      </DialogFooter>
    </>
  );
}
