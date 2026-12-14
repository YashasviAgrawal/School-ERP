"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, EyeOff, KeyRound, LogIn, ShieldCheck, UserRoundCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { setStudentPasswordAction, turnOffStudentLoginAction } from "@/server/core/identity/student-login-actions";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type StudentLoginView = {
  on: boolean;
  admissionNo: string;
  schoolCode: string;
  setByName: string | null;
  setAt: string | null;
  lastSignInAt: string | null;
  /** the password was set by the parent looking at it */
  setByMe: boolean;
};

/**
 * A parent's card on a child's profile (doc "Login methods": "Student (optional, senior
 * classes) · Admission number + password set by the parent"). Shown only when the school
 * allows a login for this child.
 */
export function StudentLoginCard({ studentId, name, status, showCode }: { studentId: string; name: string; status: StudentLoginView; showCode: boolean }) {
  const t = useT();
  const s = t.studentLogin;
  const router = useRouter();
  const [sheet, setSheet] = React.useState(false);
  // a fresh, empty form each time the sheet opens
  const [round, setRound] = React.useState(0);
  const openSheet = () => {
    setRound((n) => n + 1);
    setSheet(true);
  };
  const [confirm, setConfirm] = React.useState(false);

  return (
    <div data-testid="student-login" className="rounded-2xl border bg-card p-4 shadow-soft">
      <div className="flex items-center gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", status.on ? "bg-success-soft text-success" : "bg-primary/10 text-primary")}>
          {status.on ? <UserRoundCheck className="size-5" /> : <KeyRound className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{s.own(name)}</p>
          <p className="text-[13px] text-muted-foreground">{status.on ? (status.lastSignInAt ? s.lastSignIn(t.relative(status.lastSignInAt)) : s.neverSignedIn) : s.title}</p>
        </div>
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", status.on ? "bg-success-soft text-success" : "bg-muted text-muted-foreground")}>{status.on ? s.on : s.off}</span>
      </div>

      {status.on ? (
        <>
          <div className="mt-4 rounded-xl bg-muted/60 px-3.5 py-3">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{s.signsInWith}</p>
            <p className="mt-1 font-medium tabular-nums">{s.admissionNo(status.admissionNo)}</p>
            {showCode && <p className="text-sm text-muted-foreground">{s.schoolCode(status.schoolCode)}</p>}
            <p className="mt-2 text-xs text-muted-foreground">{s.howTo}</p>
          </div>
          {status.setByName && status.setAt && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0" />
              {s.setBy(`${status.setByName}${status.setByMe ? t.child.you : ""}`, t.date(status.setAt, "short"))}
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={openSheet}>
              {s.change}
            </Button>
            <Button variant="ghost" className="text-danger hover:bg-danger-soft" onClick={() => setConfirm(true)}>
              {s.turnOff}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-3 text-sm text-muted-foreground">{s.offHint(name)}</p>
          <Button className="mt-4 w-full" onClick={openSheet}>
            <LogIn /> {s.turnOn}
          </Button>
        </>
      )}

      <PasswordSheet
        key={round}
        open={sheet}
        onOpenChange={setSheet}
        name={name}
        admissionNo={status.admissionNo}
        changing={status.on}
        onSave={async (password) => {
          const res = await setStudentPasswordAction(studentId, password);
          if (!res.ok) return res.error.message;
          toast.success(status.on ? s.changed : s.turnedOn(name));
          setSheet(false);
          router.refresh();
          return null;
        }}
      />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={s.turnOffTitle(name)}
        description={s.turnOffHint(name)}
        confirmLabel={s.turnOff}
        tone="danger"
        onConfirm={async () => {
          const res = await turnOffStudentLoginAction(studentId);
          if (res.ok) {
            toast.success(s.turnedOff(name));
            setConfirm(false);
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}

function PasswordSheet({
  open,
  onOpenChange,
  name,
  admissionNo,
  changing,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  admissionNo: string;
  changing: boolean;
  /** answers with an error to show, or null when saved */
  onSave: (password: string) => Promise<string | null>;
}) {
  const t = useT();
  const s = t.studentLogin;
  const [password, setPassword] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [shown, setShown] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  // the same rules as the server, in the parent's language
  const problem = (p: string) =>
    p.length < 8 ? s.tooShort : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? s.mix : p.trim().toLowerCase() === admissionNo.toLowerCase() ? s.notAdmission : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = problem(password) ?? (password !== again ? s.mismatch : null);
    if (p) return setError(p);
    setError(null);
    start(async () => setError(await onSave(password)));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[480px]">
        <form onSubmit={submit} className="px-5 pb-5 pt-2">
          <SheetTitle className="text-lg">{s.sheetTitle(name)}</SheetTitle>
          <SheetDescription className="mt-0.5">{changing ? s.changeHint(name) : s.sheetHint(name)}</SheetDescription>
          <label className="mt-5 block text-sm font-medium" htmlFor="student-password">
            {s.password}
          </label>
          <div className="relative mt-1.5">
            <Input
              id="student-password"
              type={shown ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 pr-11 text-base"
              maxLength={64}
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShown((x) => !x)}
              aria-label={shown ? s.hide : s.show}
              className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
            >
              {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <label className="mt-3 block text-sm font-medium" htmlFor="student-password-again">
            {s.confirm}
          </label>
          <Input
            id="student-password-again"
            type={shown ? "text" : "password"}
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            className="mt-1.5 h-11 text-base"
            maxLength={64}
          />
          <p className="mt-2 text-xs text-muted-foreground">{s.rules}</p>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="mt-5 w-full" loading={pending}>
            {changing ? s.saveChange : s.saveFirst(name)}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
