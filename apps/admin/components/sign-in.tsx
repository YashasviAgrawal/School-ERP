"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CalendarCheck2,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Megaphone,
  MessageSquareText,
  Receipt,
  ShieldCheck,
  Smartphone,
  UserRound,
} from "lucide-react";
import { formatPhone, normalizePhone, type MembershipChoice, type OtpSent, type SignInResult } from "@erp/contracts";
import { Button, Checkbox, Field, Input, Tabs, TabsContent, TabsList, TabsTrigger, brandStyle, cn } from "@erp/ui";
import { LogoMark, SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { SchoolHintContext, useSchoolHint } from "@/lib/school-hint";
import { Note, RoleBadge } from "./bits";
import { OtpInput } from "./otp-input";

type Step =
  | { kind: "form" }
  | { kind: "code"; phone: string; resendAt: number }
  | { kind: "second"; stepToken: string; phoneEnding: string; resendAt: number }
  | { kind: "choose"; selectionToken: string; choices: MembershipChoice[] };

const DEV = process.env.NODE_ENV !== "production";
const DEMO = [
  { label: "School admin", id: "admin@stanthony.test" },
  { label: "Principal", id: "principal@stanthony.test" },
  { label: "Accountant (two schools)", id: "accounts@stanthony.test" },
];

/** Only paths inside this panel; never back to sign-in or to another site. */
function safeNext(v: string | null) {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/sign-in") ? v : "/";
}

export function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const signedOutIdle = params.get("why") === "idle";
  const session = useSession();
  const [step, setStep] = React.useState<Step>({ kind: "form" });
  const [tab, setTab] = React.useState<"password" | "code">("password");
  const hint = useSchoolHint();

  // already signed in (another tab, or the back button): straight in
  React.useEffect(() => {
    if (session.state.status === "signed_in") router.replace(next);
  }, [session.state.status, router, next]);

  const finish = (r: SignInResult) => {
    if (r.status === "choose") return setStep({ kind: "choose", selectionToken: r.selectionToken, choices: r.choices });
    if (r.status === "code") return setStep({ kind: "second", stepToken: r.stepToken, phoneEnding: r.phoneEnding, resendAt: Date.now() + r.resendIn * 1000 });
    session.signedIn(r);
    router.replace(next);
  };

  return (
    <SchoolHintContext.Provider value={hint ?? null}>
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" style={brandStyle(hint?.color)}>
        <Showcase />
        <main className="relative flex items-center justify-center px-5 py-10 sm:px-10">
          <div className="bg-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(50%_45%_at_50%_40%,black,transparent)]" />
          <div className="relative w-full max-w-[400px] animate-fade-in">
            {hint ? (
              <div className="mb-8 flex items-center gap-3">
                <SchoolMark name={hint.name} logoUrl={hint.logoUrl} className="size-11" />
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[15px] font-semibold tracking-tight">{hint.name}</div>
                  <div className="text-xs text-muted-foreground">Admin panel</div>
                </div>
              </div>
            ) : (
              <div className="mb-8 flex items-center gap-2.5 lg:hidden">
                <LogoMark className="size-9" />
                <span className="text-[15px] font-semibold tracking-tight">School ERP</span>
              </div>
            )}

            {step.kind === "choose" ? (
              <Choose step={step} onDone={finish} onBack={() => setStep({ kind: "form" })} />
            ) : step.kind === "second" ? (
              <SecondStep step={step} onDone={finish} onResent={(resendAt) => setStep({ ...step, resendAt })} onBack={() => setStep({ kind: "form" })} />
            ) : step.kind === "code" ? (
              <EnterCode step={step} onDone={finish} onResent={(resendAt) => setStep({ ...step, resendAt })} onBack={() => setStep({ kind: "form" })} />
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">{hint ? `Sign in to ${hint.name.split(",")[0]}` : "Sign in to your school"}</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">For school staff. Teachers, parents and students use the mobile app.</p>
                {signedOutIdle && (
                  <Note className="mt-5" title="You were signed out">
                    The panel wasn&apos;t used for a while, so we signed you out to keep the school&apos;s records safe. Sign in again to carry on where you
                    left off.
                  </Note>
                )}
                <Tabs value={tab} onValueChange={(v) => setTab(v as "password" | "code")} className="mt-7">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="password">
                      <KeyRound /> Password
                    </TabsTrigger>
                    <TabsTrigger value="code">
                      <MessageSquareText /> SMS code
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value="password" className="mt-6">
                    <PasswordForm onDone={finish} onUseCode={() => setTab("code")} />
                  </TabsContent>
                  <TabsContent value="code" className="mt-6">
                    <PhoneForm onSent={(phone, resendIn) => setStep({ kind: "code", phone, resendAt: Date.now() + resendIn * 1000 })} />
                  </TabsContent>
                </Tabs>
              </>
            )}

            <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-px size-3.5 shrink-0 text-success" />
              For safety, the panel signs you out when it isn&apos;t used for a while. On a shared computer, sign out when you finish.
            </p>
          </div>
        </main>
      </div>
    </SchoolHintContext.Provider>
  );
}

/* ---------------------------------------------------------------- password */

function PasswordForm({ onDone, onUseCode }: { onDone: (r: SignInResult) => void; onUseCode: () => void }) {
  const school = React.useContext(SchoolHintContext)?.slug;
  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (identifier.trim().length < 3) return setError("Enter your email or mobile number.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    setError(null);
    try {
      onDone(await api.post<SignInResult>("/auth/password", { identifier, password, surface: "admin", client: "web", school }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Email or mobile number">
        <Input
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          autoComplete="username"
          inputMode="email"
          placeholder="you@school.in or 98100 00001"
          autoFocus
          className="h-11"
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <div className="relative">
          <Input
            id="password"
            type={show ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className="h-11 pr-11"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground transition hover:text-foreground"
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </Field>
      {error && <Note tone="danger">{error}</Note>}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        Sign in
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Forgot your password?{" "}
        <button type="button" onClick={onUseCode} className="font-medium text-primary-ink hover:underline">
          Sign in with an SMS code
        </button>
      </p>
      {DEV && (
        <div className="rounded-xl border border-dashed bg-muted/40 p-3 text-xs text-muted-foreground">
          <div className="mb-2 font-medium text-foreground">Demo accounts (development only)</div>
          <div className="flex flex-wrap gap-1.5">
            {DEMO.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setIdentifier(d.id);
                  setPassword("School@123");
                }}
                className="rounded-md border bg-card px-2 py-1 transition hover:border-primary-ink/40 hover:text-foreground"
              >
                {d.label}
              </button>
            ))}
          </div>
          <div className="mt-2">Password for all: School@123</div>
        </div>
      )}
    </form>
  );
}

/* -------------------------------------------------------------------- code */

function PhoneForm({ onSent }: { onSent: (phone: string, resendIn: number) => void }) {
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normal = normalizePhone(phone);
    if (!normal) return setError("Enter your 10-digit mobile number.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<OtpSent>("/auth/otp/request", { phone: normal, surface: "admin" });
      onSent(normal, r.resendIn);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Mobile number" htmlFor="phone" hint="We'll send a 6-digit code to the number the school has for you.">
        <div className="flex h-11 overflow-hidden rounded-lg border border-input bg-card shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition focus-within:border-primary-ink focus-within:ring-4 focus-within:ring-primary-ink/15">
          <span className="flex items-center gap-1.5 border-r bg-muted/50 px-3 text-sm font-medium text-muted-foreground">
            <Smartphone className="size-4" /> +91
          </span>
          <input
            id="phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="98100 00001"
            autoFocus
            className="min-w-0 flex-1 bg-transparent px-3 text-[15px] tracking-wide outline-none placeholder:text-muted-foreground/60"
          />
        </div>
      </Field>
      {error && <Note tone="danger">{error}</Note>}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        Send code
      </Button>
    </form>
  );
}

function useCountdown(until: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.ceil((until - now) / 1000));
}

function EnterCode({
  step,
  onDone,
  onResent,
  onBack,
}: {
  step: Extract<Step, { kind: "code" }>;
  onDone: (r: SignInResult) => void;
  onResent: (resendAt: number) => void;
  onBack: () => void;
}) {
  const school = React.useContext(SchoolHintContext)?.slug;
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const wait = useCountdown(step.resendAt);

  const verify = async (value: string) => {
    if (value.length !== 6) return setError("Enter the 6-digit code.");
    setBusy(true);
    setError(null);
    try {
      onDone(await api.post<SignInResult>("/auth/otp/verify", { phone: step.phone, code: value, surface: "admin", client: "web", school }));
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const r = await api.post<OtpSent>("/auth/otp/request", { phone: step.phone, surface: "admin" });
      onResent(Date.now() + r.resendIn * 1000);
      setNotice("A new code is on its way.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div>
      <BackLink onClick={onBack}>Use a different number</BackLink>
      <h1 className="text-2xl font-semibold tracking-tight">Enter the code</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        We sent a 6-digit code by SMS to <span className="font-medium text-foreground">{formatPhone(step.phone)}</span>. It works for 5 minutes.
      </p>
      <form
        className="mt-7 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void verify(code);
        }}
      >
        <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy} invalid={Boolean(error)} />
        {error && <Note tone="danger">{error}</Note>}
        {notice && !error && <Note tone="success">{notice}</Note>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Sign in
        </Button>
      </form>
      <div className="mt-4 text-center text-sm text-muted-foreground">
        {wait > 0 ? (
          <>
            Didn&apos;t get it? You can ask again in <span className="tabular-nums font-medium text-foreground">0:{String(wait).padStart(2, "0")}</span>
          </>
        ) : (
          <button type="button" onClick={() => void resend()} className="font-medium text-primary-ink hover:underline">
            Send a new code
          </button>
        )}
      </div>
      {DEV && (
        <p className="mt-6 rounded-lg bg-muted/50 px-3 py-2 text-center text-xs text-muted-foreground">
          Development: the code is printed in the API&apos;s log.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- second step */

/** After a right password, when the school asks for it: the code sent to the person's own mobile. */
function SecondStep({
  step,
  onDone,
  onResent,
  onBack,
}: {
  step: Extract<Step, { kind: "second" }>;
  onDone: (r: SignInResult) => void;
  onResent: (resendAt: number) => void;
  onBack: () => void;
}) {
  const [code, setCode] = React.useState("");
  const [trust, setTrust] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const wait = useCountdown(step.resendAt);

  const verify = async (value: string) => {
    if (value.length !== 6) return setError("Enter the 6-digit code.");
    setBusy(true);
    setError(null);
    try {
      onDone(await api.post<SignInResult>("/auth/code/verify", { stepToken: step.stepToken, code: value, trust, client: "web" }));
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const r = await api.post<OtpSent>("/auth/code/resend", { stepToken: step.stepToken });
      onResent(Date.now() + r.resendIn * 1000);
      setNotice("A new code is on its way.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div>
      <BackLink onClick={onBack}>Back to sign in</BackLink>
      <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink">
        <Smartphone className="size-5" />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Check your phone</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Your school asks for a second step. We sent a 6-digit code by SMS to your mobile ending in{" "}
        <span className="font-medium tabular-nums text-foreground">{step.phoneEnding}</span>. It works for 5 minutes.
      </p>
      <form
        className="mt-7 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void verify(code);
        }}
      >
        <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy} invalid={Boolean(error)} />
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card px-3.5 py-3 text-sm">
          <Checkbox checked={trust} onCheckedChange={(v) => setTrust(v === true)} className="mt-0.5" aria-describedby="trust-hint" />
          <span>
            <span className="font-medium">Don&apos;t ask again on this computer for 30 days</span>
            <span id="trust-hint" className="mt-0.5 block text-xs text-muted-foreground">
              Only on a computer that is yours. Not in the staff room or a cyber café.
            </span>
          </span>
        </label>
        {error && <Note tone="danger">{error}</Note>}
        {notice && !error && <Note tone="success">{notice}</Note>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          Sign in
        </Button>
      </form>
      <div className="mt-4 text-center text-sm text-muted-foreground">
        {wait > 0 ? (
          <>
            Didn&apos;t get it? You can ask again in <span className="tabular-nums font-medium text-foreground">0:{String(wait).padStart(2, "0")}</span>
          </>
        ) : (
          <button type="button" onClick={() => void resend()} className="font-medium text-primary-ink hover:underline">
            Send a new code
          </button>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">Changed your number? Ask the school admin to update it on your staff profile.</p>
      {DEV && (
        <p className="mt-6 rounded-lg bg-muted/50 px-3 py-2 text-center text-xs text-muted-foreground">
          Development: the code is printed in the API&apos;s log.
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ choose */

function Choose({ step, onDone, onBack }: { step: Extract<Step, { kind: "choose" }>; onDone: (r: SignInResult) => void; onBack: () => void }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const pick = async (c: MembershipChoice) => {
    setBusy(c.membershipId);
    setError(null);
    try {
      onDone(await api.post<SignInResult>("/auth/select", { selectionToken: step.selectionToken, membershipId: c.membershipId, client: "web" }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <div>
      <BackLink onClick={onBack}>Use a different account</BackLink>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a school</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">You work at more than one school. You can switch later from the top bar.</p>
      <ul className="mt-6 space-y-2.5">
        {step.choices.map((c) => (
          <li key={c.membershipId}>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void pick(c)}
              style={brandStyle(c.school.color)}
              className={cn(
                "group flex w-full items-center gap-3 rounded-xl border bg-card p-3.5 text-left shadow-soft transition",
                "hover:-translate-y-px hover:border-primary-ink/40 hover:shadow-lifted disabled:opacity-60",
                busy === c.membershipId && "border-primary-ink/50",
              )}
            >
              <SchoolMark name={c.school.name} logoUrl={c.school.logoUrl} className="size-11" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{c.school.name}</div>
                <div className="mt-1">
                  <RoleBadge name={c.role.name} color={c.role.color} />
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary-ink" />
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <Note tone="danger" className="mt-4">
          {error}
        </Note>
      )}
    </div>
  );
}

function BackLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition hover:text-foreground"
    >
      <ArrowLeft className="size-4" /> {children}
    </button>
  );
}

/* ---------------------------------------------------------------- showcase */

const FEATURES = [
  { icon: CalendarCheck2, title: "Attendance in seconds", text: "Teachers mark the register on their phone; parents hear about absences at once." },
  { icon: Receipt, title: "Fees without the queue", text: "Collect at the counter or online, with receipts and gentle reminders." },
  { icon: Megaphone, title: "Everyone in the loop", text: "Notices, homework and report cards reach every family in their own app." },
  { icon: LockKeyhole, title: "Your school's data stays yours", text: "Each person sees only what their role allows, and every change is logged." },
];

function Showcase() {
  return (
    <aside className="brand-gradient relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -left-20 size-[28rem] rounded-full bg-black/10 blur-3xl" />
      <div className="relative flex items-center gap-3">
        <div className="rounded-2xl bg-white/15 p-1.5 backdrop-blur">
          <LogoMark className="size-9" />
        </div>
        <span className="text-lg font-semibold tracking-tight">School ERP</span>
      </div>

      <div className="relative max-w-lg">
        <h2 className="text-[2.1rem] font-semibold leading-tight tracking-tight text-balance">Everything your school runs on, in one calm place.</h2>
        <ul className="mt-10 space-y-6">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex gap-4">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20 backdrop-blur">
                <f.icon className="size-[18px]" />
              </div>
              <div>
                <div className="font-semibold">{f.title}</div>
                <div className="mt-0.5 text-sm leading-relaxed opacity-85">{f.text}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="relative flex items-center gap-2 text-sm opacity-80">
        <UserRound className="size-4" /> Built for school offices, teachers and families in India.
      </div>
    </aside>
  );
}
