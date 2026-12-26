"use client";
import * as React from "react";
import { Eye, EyeOff, KeyRound, LogOut } from "lucide-react";
import { NewPassword } from "@erp/contracts";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, toast } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Note } from "../bits";

/**
 * Shown instead of the panel while the person still has the temporary
 * password they were given (a new school's first admin, a reset). The API
 * refuses everything else until it is changed.
 */
export function ChooseOwnPassword() {
  const s = useSession();
  const me = s.me;
  const [v, setV] = React.useState({ current: "", next: "", again: "" });
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  if (!me) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.current) return setError("Enter the temporary password you were given.");
    const check = NewPassword.safeParse(v.next);
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Choose another password.");
    if (v.next !== v.again) return setError("The two new passwords don't match.");
    if (v.next === v.current) return setError("Choose a password that is different from the temporary one.");
    setBusy(true);
    setError(null);
    try {
      await api.put("/auth/password", { current: v.current, next: v.next });
      await s.reload();
      toast.success("Password saved. Welcome!");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const type = show ? "text" : "password";
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-5">
      <div className="w-full max-w-lg animate-fade-in">
        <div className="mb-6 flex items-center gap-3">
          <SchoolMark name={me.school.name} logoUrl={me.school.logoUrl} color={me.school.color} className="size-10" />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[15px] font-semibold">{me.school.name}</div>
            <div className="text-xs text-muted-foreground">Admin panel</div>
          </div>
        </div>
        <Card>
          <CardHeader className="block">
            <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
              <KeyRound className="size-5" />
            </div>
            <CardTitle className="text-xl">Choose your own password</CardTitle>
            <CardDescription>
              Welcome, {me.user.name.split(" ")[0]}. You signed in with a temporary password that someone else has seen. Choose one only you know before going
              on.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4" noValidate>
              <Field label="Temporary password">
                <Input type={type} value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} autoComplete="current-password" autoFocus />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password" hint="8 or more characters, with letters and a number.">
                  <Input type={type} value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} autoComplete="new-password" />
                </Field>
                <Field label="New password again">
                  <Input type={type} value={v.again} onChange={(e) => setV({ ...v, again: e.target.value })} autoComplete="new-password" />
                </Field>
              </div>
              {error && <Note tone="danger">{error}</Note>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button type="button" variant="ghost" size="sm" onClick={() => setShow((x) => !x)}>
                  {show ? <EyeOff /> : <Eye />} {show ? "Hide" : "Show"} passwords
                </Button>
                <Button type="submit" loading={busy}>
                  Save and continue
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
        <div className="mt-4 text-center">
          <Button variant="ghost" size="sm" onClick={() => void s.signOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
