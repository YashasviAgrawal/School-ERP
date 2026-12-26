"use client";
import * as React from "react";
import { KeyRound, Plus, QrCode, ShieldCheck, UserX } from "lucide-react";
import { encode } from "uqr";
import { AddPlatformUser, PLATFORM_ROLE_LABEL, type PlatformCredentials, type PlatformRoleKey, type PlatformTeamMember } from "@erp/contracts";
import {
  Avatar,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PageHeader,
  Select,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { CopyButton, Note, PlatformRoleBadge } from "./bits";
import { ErrorState, ListSkeleton, RequireRole } from "./page-state";

const ROLES: PlatformRoleKey[] = ["super_admin", "onboarding", "support"];

export function Team() {
  return (
    <RequireRole roles={["super_admin"]}>
      <TeamPage />
    </RequireRole>
  );
}

function TeamPage() {
  const { data, error, reload } = useApi<PlatformTeamMember[]>("/platform/team");
  const [adding, setAdding] = React.useState(false);
  const [issued, setIssued] = React.useState<{ creds: PlatformCredentials; reset: boolean } | null>(null);
  const [confirm, setConfirm] = React.useState<{ member: PlatformTeamMember; action: "reset" | "off" | "on" } | null>(null);

  const changeRole = async (m: PlatformTeamMember, role: PlatformRoleKey) => {
    try {
      await api.patch(`/platform/team/${m.id}`, { role });
      toast.success(`${m.name} is now ${PLATFORM_ROLE_LABEL[role].name}`);
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
      reload();
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Platform"
        title="Platform team"
        description="Everyone who signs in to this console. Each signs in with a password and an authenticator code."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add a member
          </Button>
        }
      />
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {ROLES.map((r) => (
          <div key={r} className="rounded-xl border bg-card p-4">
            <PlatformRoleBadge role={r} />
            <p className="mt-2 text-sm text-muted-foreground">{PLATFORM_ROLE_LABEL[r].description}</p>
          </div>
        ))}
      </div>
      {issued && (
        <div className="mb-5">
          <MemberCredentials creds={issued.creds} reset={issued.reset} onDone={() => setIssued(null)} />
        </div>
      )}
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={3} />
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {data.map((m) => (
              <div key={m.id} className={cn("flex flex-wrap items-center gap-3 p-4", !m.active && "opacity-60")}>
                <Avatar name={m.name} className="size-10" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {m.name}
                    {m.you && <span className="text-xs font-normal text-muted-foreground">(you)</span>}
                    {!m.active && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Switched off</span>}
                    {m.mustChangePassword && m.active && (
                      <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">Hasn&apos;t signed in yet</span>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {m.email} · {m.lastLoginAt ? `signed in ${timeAgo(m.lastLoginAt).toLowerCase()}` : "never signed in"}
                  </div>
                </div>
                {m.you ? (
                  <PlatformRoleBadge role={m.role} />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={m.role}
                      onChange={(e) => void changeRole(m, e.target.value as PlatformRoleKey)}
                      className="h-8 w-40 py-0 text-[13px]"
                      aria-label={`${m.name}'s role`}
                      disabled={!m.active}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {PLATFORM_ROLE_LABEL[r].name}
                        </option>
                      ))}
                    </Select>
                    {m.active && (
                      <Button size="sm" variant="outline" onClick={() => setConfirm({ member: m, action: "reset" })}>
                        <KeyRound /> Reset sign-in
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setConfirm({ member: m, action: m.active ? "off" : "on" })}>
                      {m.active ? (
                        <>
                          <UserX /> Switch off
                        </>
                      ) : (
                        "Switch on"
                      )}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      <AddMemberDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(c) => {
          setIssued({ creds: c, reset: false });
          reload();
        }}
      />
      <ConfirmDialog
        state={confirm}
        onClose={() => setConfirm(null)}
        onDone={(c) => {
          if (c) setIssued({ creds: c, reset: true });
          reload();
        }}
      />
    </div>
  );
}

function AddMemberDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (c: PlatformCredentials) => void }) {
  const [v, setV] = React.useState<{ name: string; email: string; role: PlatformRoleKey }>({ name: "", email: "", role: "support" });
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [last, setLast] = React.useState(open);
  if (open !== last) {
    setLast(open);
    if (open) {
      setV({ name: "", email: "", role: "support" });
      setError(null);
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = AddPlatformUser.safeParse(v);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the details.");
    setBusy(true);
    try {
      onAdded(await api.post<PlatformCredentials>("/platform/team", v));
      onClose();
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
            <DialogTitle>Add to the platform team</DialogTitle>
            <DialogDescription>They get a temporary password and an authenticator key, shown once, to sign in and choose their own password.</DialogDescription>
          </DialogHeader>
          <Field label="Name">
            <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Work email">
            <Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />
          </Field>
          <Field label="Role">
            <div className="grid gap-2" role="radiogroup" aria-label="Role">
              {ROLES.map((r) => (
                <label
                  key={r}
                  className={cn(
                    "flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition hover:bg-muted",
                    v.role === r && "border-primary-ink bg-primary/5",
                  )}
                >
                  <input type="radio" name="role" checked={v.role === r} onChange={() => setV({ ...v, role: r })} className="mt-0.5 accent-[var(--primary)]" />
                  <span>
                    <span className="font-medium">{PLATFORM_ROLE_LABEL[r].name}</span>
                    <span className="block text-xs text-muted-foreground">{PLATFORM_ROLE_LABEL[r].description}</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>
          {error && <Note tone="danger">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Add member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({
  state,
  onClose,
  onDone,
}: {
  state: { member: PlatformTeamMember; action: "reset" | "off" | "on" } | null;
  onClose: () => void;
  onDone: (c: PlatformCredentials | null) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const m = state?.member;
  const run = async () => {
    if (!state) return;
    setBusy(true);
    try {
      if (state.action === "reset") onDone(await api.post<PlatformCredentials>(`/platform/team/${state.member.id}/reset`, {}));
      else {
        await api.patch(`/platform/team/${state.member.id}`, { active: state.action === "on" });
        toast.success(state.action === "on" ? `${state.member.name} can sign in again` : `${state.member.name} is switched off`);
        onDone(null);
      }
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const text = {
    reset: {
      title: `Reset ${m?.name.split(" ")[0]}'s sign-in?`,
      body: "They get a new temporary password and a new authenticator key, and are signed out everywhere. Their old authenticator entry stops working.",
      cta: "Reset sign-in",
    },
    off: { title: `Switch off ${m?.name}?`, body: "They are signed out at once and can't sign in until switched back on.", cta: "Switch off" },
    on: { title: `Switch ${m?.name} back on?`, body: "They can sign in again with their password and authenticator.", cta: "Switch on" },
  }[state?.action ?? "reset"];
  return (
    <Dialog open={Boolean(state)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>{text.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={state?.action === "off" ? "destructive" : "default"} loading={busy} onClick={() => void run()}>
            {text.cta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Password and authenticator key, shown once: scan the code with the authenticator app, or type the key. */
function MemberCredentials({ creds, reset, onDone }: { creds: PlatformCredentials; reset: boolean; onDone: () => void }) {
  const key = creds.totpSecret.replace(/(.{4})/g, "$1 ").trim();
  return (
    <Card className="border-primary-ink/30">
      <CardContent className="space-y-5 p-6">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
            <ShieldCheck className="size-5" />
          </div>
          <div>
            <h3 className="font-semibold">{reset ? `New sign-in for ${creds.member.name}` : `${creds.member.name} is on the team`}</h3>
            <p className="text-sm text-muted-foreground">Give them these in person or over a call. They are not shown again.</p>
          </div>
        </div>
        <div className="grid gap-6 md:grid-cols-[180px_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-2">
            <QrImage text={creds.totpUri} />
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <QrCode className="size-3.5" /> Scan with the authenticator app
            </span>
          </div>
          <div className="space-y-4">
            <div>
              <div className="text-xs text-muted-foreground">Sign in with</div>
              <div className="text-sm font-medium">{creds.member.email}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Temporary password</div>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <code className="select-all font-mono text-xl font-semibold">{creds.temporaryPassword}</code>
                <CopyButton text={creds.temporaryPassword} />
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Authenticator key (if they can&apos;t scan)</div>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <code className="select-all font-mono text-sm tracking-wider">{key}</code>
                <CopyButton text={creds.totpSecret} />
              </div>
            </div>
          </div>
        </div>
        <div className="flex justify-end border-t pt-4">
          <Button variant="outline" onClick={onDone}>
            I&apos;ve passed these on
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** A QR code drawn as SVG squares; nothing leaves the browser. */
function QrImage({ text }: { text: string }) {
  const qr = React.useMemo(() => encode(text, { ecc: "M", border: 2 }), [text]);
  const cells: React.ReactNode[] = [];
  qr.data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} />);
    }),
  );
  return (
    <svg
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className="size-[180px] rounded-xl border bg-white p-1 text-black"
      role="img"
      aria-label="Authenticator QR code"
      shapeRendering="crispEdges"
    >
      <g fill="currentColor">{cells}</g>
    </svg>
  );
}
