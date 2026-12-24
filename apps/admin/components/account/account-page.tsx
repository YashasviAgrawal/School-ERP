"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Laptop, LogOut, Mail, Phone, School, Smartphone } from "lucide-react";
import { formatPhone, NewPassword, type DeviceSession, type OtpSent } from "@erp/contracts";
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
  PageHeader,
  Skeleton,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note, RoleBadge } from "../bits";
import { OtpInput } from "../otp-input";

export function AccountPage() {
  const { me } = useSession();
  const devices = useApi<DeviceSession[]>("/auth/devices");
  if (!me) return null;

  return (
    <div className="max-w-4xl">
      <PageHeader eyebrow={me.school.name} title="My account" description="Your sign-in details and the devices you're signed in on." />

      <div className="space-y-6">
        <Card className="overflow-hidden">
          <div className="brand-gradient h-20" />
          <div className="flex flex-col gap-3 px-6 pb-6 sm:flex-row sm:items-end sm:gap-4">
            <Avatar name={me.user.name} size={80} className="-mt-10 ring-4" />
            <div className="min-w-0 flex-1 sm:pb-1">
              <h2 className="truncate text-xl font-semibold tracking-tight">{me.user.name}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <RoleBadge name={me.role.name} color={me.role.color} />
                <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                  <School className="size-3.5" /> {me.school.name}
                </span>
              </div>
            </div>
          </div>
          <div className="grid gap-px border-t bg-border sm:grid-cols-2">
            <Detail icon={Mail} label="Email" value={me.user.email ?? "Not added"} />
            <Detail icon={Phone} label="Mobile" value={formatPhone(me.user.phone) || "Not added"} />
          </div>
          <p className="border-t px-6 py-3 text-xs text-muted-foreground">To change your name, email or mobile number, ask your school admin.</p>
        </Card>

        <PasswordCard hasPassword={me.user.hasPassword} phone={me.user.phone} onChanged={() => void devices.reload()} />

        <DevicesCard devices={devices} />
      </div>
    </div>
  );
}

function Detail({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 bg-card px-6 py-4">
      <Icon className="size-4 text-muted-foreground" />
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="truncate text-sm font-medium">{value}</div>
      </div>
    </div>
  );
}

function PasswordCard({ hasPassword, phone, onChanged }: { hasPassword: boolean; phone: string | null; onChanged: () => void }) {
  const session = useSession();
  const [v, setV] = React.useState({ current: "", next: "", again: "" });
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // forgot the current password: a code to their own mobile instead
  const [byCode, setByCode] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [wait, setWait] = React.useState(0);
  React.useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const sendCode = async () => {
    setSending(true);
    setError(null);
    try {
      const r = await api.post<OtpSent>("/auth/password/code", {});
      setByCode(true);
      setCode("");
      setWait(r.resendIn);
      toast.success(`Code sent to ${formatPhone(phone)}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (hasPassword && byCode && code.length !== 6) return setError("Enter the 6-digit code from the SMS.");
    if (hasPassword && !byCode && !v.current) return setError("Enter your current password.");
    const check = NewPassword.safeParse(v.next);
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Choose another password.");
    if (v.next !== v.again) return setError("The two new passwords don't match.");
    setBusy(true);
    setError(null);
    try {
      await api.put("/auth/password", hasPassword && byCode ? { code, next: v.next } : { current: hasPassword ? v.current : undefined, next: v.next });
      setV({ current: "", next: "", again: "" });
      setByCode(false);
      setCode("");
      toast.success(hasPassword ? "Password changed. Your other devices are signed out." : "Password set. You can now sign in with it.");
      await session.reload();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const type = show ? "text" : "password";
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" /> {hasPassword ? "Change password" : "Set a password"}
          </CardTitle>
          <CardDescription className="mt-1">
            {hasPassword ? "Changing it signs you out on your other devices." : "You sign in with SMS codes now. A password lets you sign in without your phone."}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid items-start gap-4 sm:grid-cols-2" noValidate>
          {hasPassword && !byCode && (
            <Field
              label="Current password"
              className="sm:col-span-2"
              hint={
                phone ? (
                  <button type="button" className="font-medium text-primary-ink hover:underline disabled:opacity-60" onClick={() => void sendCode()} disabled={sending}>
                    {sending ? "Sending a code…" : `Forgot it? Get a code by SMS to ${formatPhone(phone)} instead`}
                  </button>
                ) : (
                  "Forgot it? Ask the school admin to set a new password for you (Team access)."
                )
              }
            >
              <Input type={type} value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} autoComplete="current-password" className="sm:max-w-[calc(50%-0.5rem)]" />
            </Field>
          )}
          {hasPassword && byCode && (
            <div className="space-y-2 sm:col-span-2">
              <div className="text-sm font-medium">Code sent to {formatPhone(phone)}</div>
              <div className="max-w-xs">
                <OtpInput value={code} onChange={setCode} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <button type="button" className="font-medium text-primary-ink hover:underline disabled:text-muted-foreground disabled:no-underline" onClick={() => void sendCode()} disabled={wait > 0 || sending}>
                  {wait > 0 ? `Send again in ${wait} s` : "Send again"}
                </button>
                <button
                  type="button"
                  className="font-medium hover:underline"
                  onClick={() => {
                    setByCode(false);
                    setCode("");
                    setError(null);
                  }}
                >
                  Use my current password instead
                </button>
              </div>
            </div>
          )}
          <Field label="New password" hint="8 or more characters, with letters and a number.">
            <Input type={type} value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="New password again">
            <Input type={type} value={v.again} onChange={(e) => setV({ ...v, again: e.target.value })} autoComplete="new-password" />
          </Field>
          {error && (
            <Note tone="danger" className="sm:col-span-2">
              {error}
            </Note>
          )}
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShow((s) => !s)}>
              {show ? <EyeOff /> : <Eye />} {show ? "Hide" : "Show"} passwords
            </Button>
            <Button type="submit" loading={busy}>
              {hasPassword ? "Change password" : "Set password"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function DevicesCard({ devices }: { devices: ReturnType<typeof useApi<DeviceSession[]>> }) {
  const session = useSession();
  const router = useRouter();
  const [everywhere, setEverywhere] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const list = devices.data ?? [];

  const end = async (d: DeviceSession) => {
    setBusy(d.id);
    try {
      await api.delete(`/auth/devices/${d.id}`);
      devices.setData((rows) => rows?.filter((r) => r.id !== d.id));
      toast.success(`${d.device ?? "That device"} is signed out`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Where you&apos;re signed in</CardTitle>
          <CardDescription className="mt-1">At this school, on the web and on the app. Don&apos;t recognise one? Sign it out and change your password.</CardDescription>
        </div>
        {list.length > 1 && (
          <Button variant="outline" size="sm" onClick={() => setEverywhere(true)} className="shrink-0">
            <LogOut /> Sign out everywhere
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {devices.loading && !devices.data ? (
          <div className="space-y-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : (
          <ul className="divide-y rounded-xl border">
            {list.map((d) => {
              const phone = /android|iphone|ipad|app/i.test(d.device ?? "");
              const Icon = phone ? Smartphone : Laptop;
              return (
                <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{d.device ?? "Unknown device"}</span>
                      {d.current && <Badge tone="success">This device</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Active {timeAgo(d.lastUsedAt ?? d.createdAt).toLowerCase()}
                      {d.ip && <span className="font-mono"> · {d.ip}</span>}
                    </div>
                  </div>
                  {!d.current && (
                    <Button variant="ghost" size="sm" loading={busy === d.id} onClick={() => void end(d)}>
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog open={everywhere} onOpenChange={setEverywhere}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sign out everywhere?</DialogTitle>
            <DialogDescription>Every device signed in as you at this school, including this one, will need to sign in again. Computers you trusted for the sign-in code will ask for it again.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-6">
            <Button variant="ghost" onClick={() => setEverywhere(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                try {
                  await api.post("/auth/sign-out-everywhere");
                  await session.signOut();
                  router.replace("/sign-in");
                } catch (e) {
                  toast.error(errorMessage(e));
                  setEverywhere(false);
                }
              }}
            >
              Sign out everywhere
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
