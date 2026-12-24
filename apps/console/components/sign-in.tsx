"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Eye, EyeOff, FileArchive, LifeBuoy, ShieldCheck, Smartphone } from "lucide-react";
import type { PlatformSignInResult } from "@erp/contracts";
import { Button, Field, Input } from "@erp/ui";
import { LogoMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Note } from "./bits";
import { OtpInput } from "./otp-input";

const DEV = process.env.NODE_ENV !== "production";
const DEMO = { email: "platform@erp.test", password: "Platform@123", key: "JBSWY3DPEHPK3PXP" };

/** Only paths inside the console; never back to sign-in or to another site. */
function safeNext(v: string | null) {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/sign-in") ? v : "/";
}

export function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const signedOutIdle = params.get("why") === "idle";
  const session = useSession();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (session.state.status === "signed_in") router.replace(next);
  }, [session.state.status, router, next]);

  const submit = async (e?: React.FormEvent, withCode = code) => {
    e?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter your work email.");
    if (!password) return setError("Enter your password.");
    if (!/^\d{6}$/.test(withCode)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<PlatformSignInResult>("/platform/auth/sign-in", { email: email.trim(), password, code: withCode });
      session.signedIn(r);
      router.replace(next);
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <Showcase />
      <main className="relative flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:radial-gradient(50%_45%_at_50%_40%,black,transparent)]" />
        <div className="relative w-full max-w-[400px] animate-fade-in">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <LogoMark className="size-9" />
            <span className="text-[15px] font-semibold tracking-tight">School ERP console</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in to the console</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">For the platform team. Schools sign in at their own admin panel.</p>
          {signedOutIdle && (
            <Note className="mt-5" title="You were signed out">
              The console wasn&apos;t used for 15 minutes, so we signed you out. Sign in again to carry on where you left off.
            </Note>
          )}

          <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
            <Field label="Work email">
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                type="email"
                autoComplete="username"
                placeholder="you@company.in"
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
            <Field label="Code from your authenticator app" hint="Google Authenticator, Microsoft Authenticator or similar. A new code every 30 seconds.">
              <OtpInput value={code} onChange={setCode} onComplete={(c) => void submit(undefined, c)} disabled={busy} invalid={Boolean(error)} />
            </Field>
            {error && <Note tone="danger">{error}</Note>}
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              Sign in
            </Button>
          </form>

          {DEV && (
            <div className="mt-5 rounded-xl border border-dashed bg-muted/40 p-3 text-xs text-muted-foreground">
              <div className="mb-1.5 font-medium text-foreground">Demo console account (development only)</div>
              <div>
                {DEMO.email} / {DEMO.password}, authenticator key {DEMO.key}
              </div>
              <button
                type="button"
                className="mt-2 rounded-md border bg-card px-2 py-1 transition hover:border-primary-ink/40 hover:text-foreground"
                onClick={() => {
                  setEmail(DEMO.email);
                  setPassword(DEMO.password);
                  void devTotp(DEMO.key).then(setCode);
                }}
              >
                Fill in the demo account
              </button>
            </div>
          )}

          <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-px size-3.5 shrink-0 text-success" />
            Every time you open a school&apos;s data you&apos;ll be asked why, and the school sees it. Lost your authenticator? Ask a super admin to reset it.
          </p>
        </div>
      </main>
    </div>
  );
}

const FEATURES = [
  { icon: Building2, title: "A school live in minutes", text: "Details, plan, brand and its first admin in one guided form." },
  { icon: LifeBuoy, title: "Support with a reason", text: "Open a school read-only when it asks for help. Every visit is in the school's own log." },
  { icon: FileArchive, title: "Its data stays its own", text: "A school that leaves takes a ZIP of everything with it." },
  { icon: Smartphone, title: "Two steps to sign in", text: "Password and authenticator code, for everyone on the platform team." },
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
        <div className="leading-tight">
          <div className="text-lg font-semibold tracking-tight">School ERP</div>
          <div className="text-sm opacity-80">Platform console</div>
        </div>
      </div>
      <div className="relative max-w-lg">
        <h2 className="text-[2.1rem] font-semibold leading-tight tracking-tight text-balance">
          Every school on the platform, set up and looked after from one place.
        </h2>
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
      <div className="relative text-sm opacity-80">The console signs you out after 15 minutes without use.</div>
    </aside>
  );
}

/** Development only: the demo account's current authenticator code (RFC 6238), computed in the browser. */
async function devTotp(base32: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const keyBytes = new Uint8Array(Math.floor(bits.length / 8)).map((_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  const counter = new ArrayBuffer(8);
  new DataView(counter).setUint32(4, Math.floor(Date.now() / 1000 / 30));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const o = mac[mac.length - 1]! & 0xf;
  const n = (((mac[o]! & 0x7f) << 24) | (mac[o + 1]! << 16) | (mac[o + 2]! << 8) | mac[o + 3]!) % 1_000_000;
  return String(n).padStart(6, "0");
}
