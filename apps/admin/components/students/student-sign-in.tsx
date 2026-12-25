"use client";
import * as React from "react";
import { Copy, KeyRound, PowerOff, Smartphone } from "lucide-react";
import type { StudentAppSignIn, StudentDetail } from "@erp/contracts";
import { Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { ConfirmDialog } from "../confirm";

/**
 * The student's own sign-in to the app (school code, admission number and a
 * password), for the office: give it, set a new password when it's
 * forgotten, or switch it off. Parents' access doesn't change with it.
 */
export function AppSignInPanel({ s, onChanged }: { s: StudentDetail; onChanged: (s: StudentDetail) => void }) {
  const [ask, setAsk] = React.useState<"password" | "off" | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [issued, setIssued] = React.useState<StudentAppSignIn | null>(null);
  const first = s.name.split(" ")[0];
  const studying = s.status === "active";

  const give = async () => {
    const result = await api.post<StudentAppSignIn>(`/students/${s.id}/app-sign-in`);
    setIssued(result);
    onChanged(await api.get<StudentDetail>(`/students/${s.id}`));
  };

  const giveNow = async () => {
    setBusy(true);
    try {
      await give();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const text =
    s.appSignIn === "on"
      ? `${first} signs in to the app as a student with the school code, admission number ${s.admissionNo} and their password.`
      : s.appSignIn === "off"
        ? studying
          ? `Switched off: ${first} can't sign in to the app. Switching it on again gives a new password.`
          : `Switched off when ${first} left. Re-admit them to give it again.`
        : studying
          ? `${first} can have their own sign-in to the app, to see their timetable, homework, results and notices. Their parents keep theirs either way.`
          : `${first} has left, so they can't be given one.`;

  return (
    <Card className="p-6">
      <div className="mb-2 flex items-center gap-2">
        <Smartphone className="size-4 text-muted-foreground" />
        <h2 className="font-semibold">App sign-in</h2>
      </div>
      <p className="text-sm text-muted-foreground">{text}</p>
      {studying && (
        <div className="mt-4 flex flex-wrap gap-2">
          {s.appSignIn === "none" && (
            <Button size="sm" loading={busy} onClick={() => void giveNow()}>
              <KeyRound /> Give an app sign-in
            </Button>
          )}
          {s.appSignIn === "on" && (
            <>
              <Button size="sm" variant="outline" onClick={() => setAsk("password")}>
                <KeyRound /> Set a new password
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAsk("off")}>
                <PowerOff /> Switch off
              </Button>
            </>
          )}
          {s.appSignIn === "off" && (
            <Button size="sm" variant="outline" loading={busy} onClick={() => void giveNow()}>
              <KeyRound /> Switch on with a new password
            </Button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={ask === "password"}
        onOpenChange={(v) => !v && setAsk(null)}
        title={`Set a new password for ${first}?`}
        description="For a forgotten password. The old one stops working and they are signed out of the app everywhere. You'll see the new one once."
        confirmLabel="Set a new password"
        tone="default"
        onConfirm={async () => {
          await give();
          setAsk(null);
        }}
      />
      <ConfirmDialog
        open={ask === "off"}
        onOpenChange={(v) => !v && setAsk(null)}
        title={`Switch off ${first}'s app sign-in?`}
        description="They are signed out at once and can't sign in as a student until you switch it on again. Their parents' access is unchanged."
        confirmLabel="Switch off"
        onConfirm={async () => {
          onChanged(await api.delete<StudentDetail>(`/students/${s.id}/app-sign-in`));
          setAsk(null);
          toast.success(`${first}'s app sign-in is off`);
        }}
      />

      <Dialog open={Boolean(issued)} onOpenChange={(v) => !v && setIssued(null)}>
        <DialogContent className="sm:max-w-md">
          {issued && (
            <>
              <DialogHeader>
                <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-success-soft text-success">
                  <KeyRound className="size-5" />
                </div>
                <DialogTitle>{first}&apos;s app sign-in</DialogTitle>
                <DialogDescription>
                  Give these to {first} or their parents. In the app they choose Student and type them in. The password is shown only now; if it&apos;s lost,
                  set another.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-5 space-y-2 rounded-xl border bg-muted/40 p-4 font-mono text-sm">
                {[
                  ["School code", issued.schoolCode],
                  ["Admission number", issued.admissionNo],
                  ["Password", issued.password],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{k}</span>
                    <span className="truncate">{v}</span>
                  </div>
                ))}
              </div>
              <DialogFooter className="mt-6">
                <Button
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `${s.name}'s sign-in to the school app (choose Student)\nSchool code: ${issued.schoolCode}\nAdmission number: ${issued.admissionNo}\nPassword: ${issued.password}`,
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
    </Card>
  );
}
