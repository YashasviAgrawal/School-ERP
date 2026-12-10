"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/action";

type Sent = { expiresInSec: number; devCode?: string; maskedMobile: string };

/**
 * Two steps: a code goes to the NEW number; once it is typed in, the login
 * number changes and the person is signed out on every device.
 */
export function ChangeMobileDialog({
  open,
  onOpenChange,
  personName,
  currentMobile,
  self,
  request,
  confirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  personName: string;
  currentMobile: string | null;
  self?: boolean;
  request: (mobile: string) => Promise<ActionResult<Sent>>;
  confirm: (mobile: string, code: string) => Promise<ActionResult<unknown> | void>;
}) {
  const router = useRouter();
  const t = useT();
  const P = t.teacher.pf;
  const [mobile, setMobile] = React.useState("");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState<Sent | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const reset = (o: boolean) => {
    if (!o) {
      setMobile("");
      setCode("");
      setSent(null);
      setError(null);
    }
    onOpenChange(o);
  };

  const send = () =>
    start(async () => {
      setError(null);
      const res = await request(mobile);
      if (!res.ok) return void setError(res.error.message);
      setSent(res.data);
    });

  const verify = () =>
    start(async () => {
      setError(null);
      const res = await confirm(mobile, code);
      if (res && !res.ok) return void setError(res.error.message);
      toast.success(self ? P.changedSelf : `${personName}'s mobile number changed`, {
        description: self ? undefined : "They have been signed out on every device and sign in again with the new number.",
      });
      reset(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{self ? P.changeYours : `Change ${personName}'s mobile`}</DialogTitle>
          <DialogDescription>
            {self ? P.howYouSignIn : `${personName} signs in with this number.`}
            {P.weSendCode}
          </DialogDescription>
        </DialogHeader>

        {!sent ? (
          <div className="grid gap-4">
            {currentMobile && (
              <div className="flex items-center gap-3 rounded-xl border bg-muted/40 px-3 py-2.5 text-sm">
                <Smartphone className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">{P.nowLabel}</span>
                <span className="font-medium tabular-nums">{currentMobile}</span>
              </div>
            )}
            <Field label={P.newMobile} hint={P.tenDigits}>
              <Input inputMode="numeric" autoFocus value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="98765 43210" onKeyDown={(e) => e.key === "Enter" && mobile && send()} />
            </Field>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="flex gap-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" />
              <p>
                {P.sentCodeA}
                <span className="font-medium">{sent.maskedMobile}</span>
                {P.sentCodeB} {self ? P.typeBelow : `Ask ${personName.split(" ")[0]} to read it out to you.`}
                {sent.devCode && <span className="mt-1 block text-xs text-muted-foreground">{P.demoCode(sent.devCode)}</span>}
              </p>
            </div>
            <Field label={P.code}>
              <Input
                inputMode="numeric"
                autoFocus
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="text-center text-lg tracking-[0.5em] tabular-nums"
                onKeyDown={(e) => e.key === "Enter" && code.length === 6 && verify()}
              />
            </Field>
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-px size-3.5 shrink-0" />
              {self ? P.signedOutSelf : `${personName.split(" ")[0]} will be signed out on every device, in case the old phone is in someone else's hands.`}
            </p>
          </div>
        )}

        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <DialogFooter>
          {sent ? (
            <>
              <Button variant="ghost" onClick={() => setSent(null)}>
                {P.back}
              </Button>
              <Button loading={pending} disabled={code.length !== 6} onClick={verify}>
                {P.changeNumber}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => reset(false)}>
                {t.common.cancel}
              </Button>
              <Button loading={pending} disabled={mobile.replace(/\D/g, "").length < 10} onClick={send}>
                {P.sendCode}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
