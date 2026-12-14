"use client";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Building2, Hash, KeyRound, Lock, Mail, Pencil, Smartphone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import type { ActionResult } from "@/lib/action";
import {
  adminPasswordAction,
  familySendOtpAction,
  familyVerifyOtpAction,
  platformPasswordAction,
  resendSecondFactorAction,
  secondFactorAction,
  studentSignInAction,
  teacherPasswordAction,
  teacherSendOtpAction,
  teacherVerifyOtpAction,
} from "@/server/auth/actions";
import { DevCodeHint, OtpInput, PhoneField, ResendTimer } from "./otp-input";

function useNext() {
  return useSearchParams().get("next") ?? undefined;
}

function ErrorNote({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger animate-slide-up">
      {message}
    </div>
  );
}

/** Second screen of every OTP flow. */
function OtpStep({
  maskedMobile,
  devCode,
  onVerify,
  onResend,
  onBack,
  backLabel = "Change number",
}: {
  maskedMobile: string;
  devCode?: string;
  onVerify: (code: string) => Promise<ActionResult<unknown> | undefined>;
  onResend: () => Promise<void>;
  onBack: () => void;
  backLabel?: string;
}) {
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const verify = (c: string) =>
    start(async () => {
      setError(null);
      const res = await onVerify(c);
      if (res && !res.ok) {
        setError(res.error.message);
        setCode("");
      }
    });

  return (
    <form
      className="grid gap-5 animate-slide-up"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) verify(code);
      }}
    >
      <div className="flex items-center justify-between rounded-xl border bg-card px-3.5 py-3 shadow-soft">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Smartphone className="size-4" />
          </div>
          <div className="text-sm">
            <div className="text-muted-foreground">Code sent to</div>
            <div className="font-semibold tracking-wide">+91 {maskedMobile}</div>
          </div>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <Pencil /> {backLabel}
        </Button>
      </div>
      <OtpInput value={code} onChange={setCode} onComplete={verify} disabled={pending} invalid={!!error} />
      <DevCodeHint code={devCode} />
      <ErrorNote message={error} />
      <Button type="submit" size="xl" loading={pending} disabled={code.length !== 6}>
        Verify &amp; continue
      </Button>
      <div className="text-center">
        <ResendTimer onResend={() => void onResend()} />
      </div>
    </form>
  );
}

/* ----------------------------------------------------------------------- */
/* Parent / student app                                                      */
/* ----------------------------------------------------------------------- */

export function FamilyLoginForm({ schoolCode }: { schoolCode?: string | null }) {
  const next = useNext();
  const [mobile, setMobile] = React.useState("");
  const [step, setStep] = React.useState<{ masked: string; dev?: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const send = () =>
    start(async () => {
      setError(null);
      const res = await familySendOtpAction({ mobile, schoolCode });
      if (!res.ok) return setError(res.error.message);
      setStep({ masked: res.data.maskedMobile, dev: res.data.devCode });
      toast.success("We've sent a 6-digit code by SMS");
    });

  if (step) {
    return (
      <OtpStep
        maskedMobile={step.masked}
        devCode={step.dev}
        onBack={() => setStep(null)}
        onResend={async () => {
          const res = await familySendOtpAction({ mobile, schoolCode });
          if (res.ok) setStep({ masked: res.data.maskedMobile, dev: res.data.devCode });
          else toast.error(res.error.message);
        }}
        onVerify={(code) => familyVerifyOtpAction({ mobile, code, schoolCode, next })}
      />
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Field label="Parent's mobile number" hint="Use the number you gave the school at admission.">
        <PhoneField value={mobile} onChange={setMobile} autoFocus disabled={pending} />
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" size="xl" loading={pending} disabled={mobile.length !== 10}>
        Get OTP <ArrowRight />
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        No sign-up needed — your school has already linked your number to your child.
      </p>
    </form>
  );
}

/**
 * A student's own login (doc: "Student (optional, senior classes) · Admission number +
 * password set by the parent"). In a school's own app the school is known; in the common app
 * the student types the school code.
 */
export function StudentLoginForm({ brandedCode }: { brandedCode?: string | null }) {
  const next = useNext();
  const [schoolCode, setSchoolCode] = React.useState("");
  const [admissionNo, setAdmissionNo] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const ready = (brandedCode || schoolCode.trim()) && admissionNo.trim() && password;

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await studentSignInAction({ schoolCode: brandedCode ? null : schoolCode, brandedCode, admissionNo, password, next });
          if (res && !res.ok) setError(res.error.message);
        });
      }}
    >
      {!brandedCode && (
        <Field htmlFor="student-school" label="School code" hint="Your parent can find it in the parent app, on your profile.">
          <IconInput id="student-school" icon={Building2} value={schoolCode} onChange={(v) => setSchoolCode(v.toUpperCase())} placeholder="e.g. STANTHONY" autoComplete="organization" autoFocus />
        </Field>
      )}
      <Field htmlFor="student-admission" label="Admission number">
        <IconInput id="student-admission" icon={Hash} value={admissionNo} onChange={(v) => setAdmissionNo(v.toUpperCase())} placeholder="e.g. SA140901" autoComplete="username" autoCapitalize="characters" autoFocus={!!brandedCode} />
      </Field>
      <Field htmlFor="student-password" label="Password" hint="The password your parent set for you.">
        <IconInput id="student-password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" size="xl" loading={pending} disabled={!ready}>
        Sign in <ArrowRight />
      </Button>
      <p className="text-center text-xs text-muted-foreground">You can see your homework, timetable and marks. Only your parents can change anything.</p>
    </form>
  );
}

/* ----------------------------------------------------------------------- */
/* Teacher app                                                               */
/* ----------------------------------------------------------------------- */

export function TeacherLoginForm() {
  const next = useNext();
  const [mobile, setMobile] = React.useState("");
  const [step, setStep] = React.useState<{ masked: string; dev?: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [schoolCode, setSchoolCode] = React.useState("");
  const [employeeId, setEmployeeId] = React.useState("");
  const [password, setPassword] = React.useState("");

  if (step) {
    return (
      <OtpStep
        maskedMobile={step.masked}
        devCode={step.dev}
        onBack={() => setStep(null)}
        onResend={async () => {
          const res = await teacherSendOtpAction({ mobile });
          if (res.ok) setStep({ masked: res.data.maskedMobile, dev: res.data.devCode });
          else toast.error(res.error.message);
        }}
        onVerify={(code) => teacherVerifyOtpAction({ mobile, code, next })}
      />
    );
  }

  return (
    <Tabs defaultValue="otp" onValueChange={() => setError(null)}>
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="otp">
          <Smartphone /> Mobile OTP
        </TabsTrigger>
        <TabsTrigger value="password">
          <KeyRound /> Employee ID
        </TabsTrigger>
      </TabsList>
      <TabsContent value="otp">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const res = await teacherSendOtpAction({ mobile });
              if (!res.ok) return setError(res.error.message);
              setStep({ masked: res.data.maskedMobile, dev: res.data.devCode });
            });
          }}
        >
          <Field label="Your mobile number">
            <PhoneField value={mobile} onChange={setMobile} autoFocus disabled={pending} />
          </Field>
          <ErrorNote message={error} />
          <Button type="submit" size="xl" loading={pending} disabled={mobile.length !== 10}>
            Get OTP <ArrowRight />
          </Button>
        </form>
      </TabsContent>
      <TabsContent value="password">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const res = await teacherPasswordAction({ schoolCode, employeeId, password, next });
              if (res && !res.ok) setError(res.error.message);
            });
          }}
        >
          <Field htmlFor="teacher-school" label="School code">
            <IconInput id="teacher-school" icon={Building2} value={schoolCode} onChange={(v) => setSchoolCode(v.toUpperCase())} placeholder="e.g. STANTHONY" autoComplete="organization" />
          </Field>
          <Field htmlFor="teacher-employee" label="Employee ID">
            <IconInput id="teacher-employee" icon={UserRound} value={employeeId} onChange={setEmployeeId} placeholder="e.g. EMP014" autoComplete="username" />
          </Field>
          <Field htmlFor="teacher-password" label="Password">
            <IconInput id="teacher-password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />
          </Field>
          <ErrorNote message={error} />
          <Button type="submit" size="xl" loading={pending} disabled={!schoolCode || !employeeId || !password}>
            Sign in <ArrowRight />
          </Button>
        </form>
      </TabsContent>
    </Tabs>
  );
}

function IconInput({
  icon: Icon,
  value,
  onChange,
  ...props
}: { icon: React.ComponentType<{ className?: string }>; value: string; onChange: (v: string) => void } & Omit<React.ComponentProps<"input">, "onChange" | "value">) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} className="h-12 rounded-xl pl-10 text-[15px]" {...props} />
    </div>
  );
}

/* ----------------------------------------------------------------------- */
/* Admin panel & platform console: password, then OTP second step           */
/* ----------------------------------------------------------------------- */

export function AdminLoginForm({ defaultSchoolCode, lockSchool }: { defaultSchoolCode?: string; lockSchool?: boolean }) {
  const next = useNext();
  const [schoolCode, setSchoolCode] = React.useState(defaultSchoolCode ?? "");
  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [step, setStep] = React.useState<{ pending: string; masked: string; dev?: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  if (step) {
    return (
      <OtpStep
        maskedMobile={step.masked}
        devCode={step.dev}
        backLabel="Back"
        onBack={() => setStep(null)}
        onResend={async () => {
          const res = await resendSecondFactorAction(step.pending);
          if (res.ok) setStep({ ...step, dev: res.data.devCode });
          else toast.error(res.error.message);
        }}
        onVerify={(code) => secondFactorAction({ surface: "admin", pending: step.pending, code, next })}
      />
    );
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await adminPasswordAction({ schoolCode, identifier, password });
          if (!res.ok) return setError(res.error.message);
          setStep({ pending: res.data.pending, masked: res.data.maskedMobile, dev: res.data.devCode });
        });
      }}
    >
      <Field htmlFor="admin-school" label="School code">
        <IconInput
          id="admin-school"
          icon={Building2}
          value={schoolCode}
          onChange={(v) => setSchoolCode(v.toUpperCase())}
          placeholder="e.g. STANTHONY"
          readOnly={lockSchool}
          autoComplete="organization"
        />
      </Field>
      <Field htmlFor="admin-identifier" label="Email, mobile or employee ID">
        <IconInput id="admin-identifier" icon={Mail} value={identifier} onChange={setIdentifier} placeholder="principal@school.edu.in" autoComplete="username" autoFocus={lockSchool} />
      </Field>
      <Field htmlFor="admin-password" label="Password">
        <IconInput id="admin-password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" size="xl" loading={pending} disabled={!schoolCode || !identifier || !password}>
        Continue <ArrowRight />
      </Button>
      <p className="text-center text-xs text-muted-foreground">For your security we&apos;ll also send a one-time code to your mobile.</p>
    </form>
  );
}

export function PlatformLoginForm() {
  const next = useNext();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [step, setStep] = React.useState<{ pending: string; masked: string; dev?: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  if (step) {
    return (
      <OtpStep
        maskedMobile={step.masked}
        devCode={step.dev}
        backLabel="Back"
        onBack={() => setStep(null)}
        onResend={async () => {
          const res = await resendSecondFactorAction(step.pending);
          if (res.ok) setStep({ ...step, dev: res.data.devCode });
        }}
        onVerify={(code) => secondFactorAction({ surface: "platform", pending: step.pending, code, next })}
      />
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await platformPasswordAction({ email, password });
          if (!res.ok) return setError(res.error.message);
          setStep({ pending: res.data.pending, masked: res.data.maskedMobile, dev: res.data.devCode });
        });
      }}
    >
      <Field htmlFor="platform-email" label="Work email">
        <IconInput id="platform-email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="you@vps.in" autoComplete="username" autoFocus />
      </Field>
      <Field htmlFor="platform-password" label="Password">
        <IconInput id="platform-password" icon={Lock} type="password" value={password} onChange={setPassword} placeholder="••••••••" autoComplete="current-password" />
      </Field>
      <ErrorNote message={error} />
      <Button type="submit" size="xl" loading={pending} disabled={!email || !password}>
        Continue <ArrowRight />
      </Button>
    </form>
  );
}
