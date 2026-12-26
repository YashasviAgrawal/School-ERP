"use client";
import * as React from "react";
import { Eye, EyeOff, KeyRound, LogOut } from "lucide-react";
import { NewPassword } from "@erp/contracts";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, toast } from "@erp/ui";
import { LogoMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Note } from "./bits";

/** Change the console password: current, new, new again. Ends the person's other console sessions. */
export function PasswordForm({
  onDone,
  submitLabel = "Change password",
  currentLabel = "Current password",
}: {
  onDone?: () => void;
  submitLabel?: string;
  currentLabel?: string;
}) {
  const [v, setV] = React.useState({ current: "", next: "", again: "" });
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.current) return setError("Enter your current password.");
    const check = NewPassword.safeParse(v.next);
    if (!check.success) return setError(check.error.issues[0]?.message ?? "Choose another password.");
    if (v.next !== v.again) return setError("The two new passwords don't match.");
    if (v.next === v.current) return setError("Choose a password that is different from the current one.");
    setBusy(true);
    setError(null);
    try {
      await api.put("/platform/auth/password", { current: v.current, next: v.next });
      setV({ current: "", next: "", again: "" });
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const type = show ? "text" : "password";
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label={currentLabel}>
        <Input type={type} value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} autoComplete="current-password" />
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
        <Button type="button" variant="ghost" size="sm" onClick={() => setShow((s) => !s)}>
          {show ? <EyeOff /> : <Eye />} {show ? "Hide" : "Show"} passwords
        </Button>
        <Button type="submit" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Shown instead of the console while the person still has the temporary password they were given. */
export function ChooseOwnPassword() {
  const s = useSession();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-5">
      <div className="w-full max-w-lg animate-fade-in">
        <div className="mb-6 flex items-center gap-2.5">
          <LogoMark className="size-9" />
          <span className="text-[15px] font-semibold tracking-tight">School ERP console</span>
        </div>
        <Card>
          <CardHeader className="block">
            <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
              <KeyRound className="size-5" />
            </div>
            <CardTitle className="text-xl">Choose your own password</CardTitle>
            <CardDescription>
              Welcome, {s.me?.name.split(" ")[0]}. You signed in with a temporary password that someone else has seen. Choose one only you know before going on.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PasswordForm
              currentLabel="Temporary password"
              submitLabel="Save and continue"
              onDone={() => {
                toast.success("Password saved");
                void s.reload();
              }}
            />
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
