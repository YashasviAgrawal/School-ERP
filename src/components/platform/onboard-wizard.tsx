"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Copy, Crown, KeyRound, Layers, Palette, Rocket, Smartphone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, Select } from "@/components/ui/input";
import { ColorPicker } from "@/components/common/color-picker";
import { ModuleIcon } from "@/components/rbac/module-icon";
import { BOARDS, INDIAN_STATES, suggestCode } from "@/lib/india";
import { cn, initials, readableOn } from "@/lib/utils";
import { onboardSchoolAction } from "@/server/core/platform/actions";

type Plan = { key: string; name: string; description: string | null; modules: string[] };
type Mod = { key: string; name: string; description: string; icon: string };

const STEPS = [
  { key: "school", label: "School", icon: Building2 },
  { key: "brand", label: "Brand & apps", icon: Palette },
  { key: "plan", label: "Plan & modules", icon: Layers },
  { key: "principal", label: "Principal", icon: UserRound },
  { key: "review", label: "Review", icon: Rocket },
] as const;

type FieldErrors = Record<string, string | undefined>;

export function OnboardWizard({ plans, modules }: { plans: Plan[]; modules: Mod[] }) {
  const [step, setStep] = React.useState(0);
  const [pending, start] = React.useTransition();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [codeTouched, setCodeTouched] = React.useState(false);
  const [done, setDone] = React.useState<null | { schoolId: string; code: string; principal: { name: string; email: string | null; mobile: string }; tempPassword: string | null; existingAccount: boolean }>(null);
  const defaultPlan = plans.find((p) => p.key === "standard") ?? plans[0];
  const [s, setS] = React.useState({
    name: "",
    shortName: "",
    code: "",
    board: "CBSE",
    addressLine: "",
    city: "",
    state: "",
    pincode: "",
    phone: "",
    email: "",
    brandColor: "#2952e3",
    brandedAppName: "",
    subdomain: "",
    planKey: defaultPlan?.key ?? "standard",
    modules: defaultPlan?.modules ?? [],
  });
  const [p, setP] = React.useState({ name: "", mobile: "", email: "" });
  const set = (patch: Partial<typeof s>) => setS((x) => ({ ...x, ...patch }));

  const validate = (i: number): FieldErrors => {
    const e: FieldErrors = {};
    if (i === 0) {
      if (s.name.trim().length < 3) e.name = "Enter the school's full name.";
      if (!/^[A-Z0-9]{3,16}$/.test(s.code)) e.code = "3–16 letters or numbers, no spaces.";
      if (s.pincode && !/^\d{6}$/.test(s.pincode)) e.pincode = "PIN code has 6 digits.";
      if (s.email && !/^\S+@\S+\.\S+$/.test(s.email)) e.email = "Enter a valid email.";
    }
    if (i === 1 && s.subdomain && !/^[a-z0-9-]{3,30}$/.test(s.subdomain)) e.subdomain = "3–30 letters, numbers or dashes.";
    if (i === 3) {
      if (p.name.trim().length < 3) e.pName = "Enter the principal's name.";
      if (!/^(\+?91)?[6-9]\d{9}$/.test(p.mobile.replace(/\D/g, "").replace(/^0/, ""))) e.pMobile = "Enter a 10-digit mobile number.";
      if (!/^\S+@\S+\.\S+$/.test(p.email)) e.pEmail = "Enter the principal's email.";
    }
    return e;
  };

  const next = () => {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length) return;
    setStep((x) => Math.min(x + 1, STEPS.length - 1));
  };

  const submit = () =>
    start(async () => {
      setServerError(null);
      const res = await onboardSchoolAction({
        school: { ...s, subdomain: s.subdomain || null, timeZone: "Asia/Kolkata" },
        principal: p,
      });
      if (!res.ok) {
        setServerError(res.error.message);
        return;
      }
      setDone(res.data);
      toast.success(`${s.name} is on VPS`, { description: "The principal's login details were sent by SMS." });
    });

  if (done) return <Success data={done} name={s.name} brandColor={s.brandColor} />;

  const plan = plans.find((x) => x.key === s.planKey);
  const display = s.shortName || s.name || "Your school";

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* stepper */}
      <ol className="flex gap-2 overflow-x-auto scrollbar-none lg:flex-col lg:gap-1">
        {STEPS.map((st, i) => (
          <li key={st.key}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => i < step && setStep(i)}
              className={cn(
                "flex w-full items-center gap-3 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-sm transition",
                i === step ? "bg-card font-semibold shadow-soft ring-1 ring-border" : i < step ? "text-foreground hover:bg-muted" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  i < step && "border-success bg-success text-white",
                  i === step && "border-primary bg-primary text-primary-foreground",
                )}
              >
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              {st.label}
            </button>
          </li>
        ))}
      </ol>

      <Card className="p-6 sm:p-8">
        {step === 0 && (
          <Section title="Tell us about the school" text="This appears on the admin panel, report cards and the parent app.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="School name" required error={errors.name} className="sm:col-span-2">
                <Input
                  autoFocus
                  value={s.name}
                  placeholder="e.g. Sunrise Public School"
                  onChange={(e) => set({ name: e.target.value, ...(codeTouched ? {} : { code: suggestCode(e.target.value) }) })}
                />
              </Field>
              <Field label="Short name" hint="Used where space is tight, e.g. “Sunrise”.">
                <Input value={s.shortName} maxLength={40} onChange={(e) => set({ shortName: e.target.value })} />
              </Field>
              <Field label="School code" required error={errors.code} hint="Staff type this to sign in. Can't be changed later.">
                <Input
                  value={s.code}
                  className="font-mono uppercase tracking-wider"
                  maxLength={16}
                  onChange={(e) => {
                    setCodeTouched(true);
                    set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") });
                  }}
                />
              </Field>
              <Field label="Board">
                <Select value={s.board} onChange={(e) => set({ board: e.target.value })}>
                  {BOARDS.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Office phone">
                <Input value={s.phone} inputMode="tel" onChange={(e) => set({ phone: e.target.value })} />
              </Field>
              <Field label="Office email" error={errors.email} className="sm:col-span-2">
                <Input value={s.email} type="email" onChange={(e) => set({ email: e.target.value })} placeholder="office@school.edu.in" />
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <Input value={s.addressLine} onChange={(e) => set({ addressLine: e.target.value })} />
              </Field>
              <Field label="City">
                <Input value={s.city} onChange={(e) => set({ city: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="State">
                  <Select value={s.state} onChange={(e) => set({ state: e.target.value })}>
                    <option value="">Choose…</option>
                    {INDIAN_STATES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="PIN code" error={errors.pincode}>
                  <Input value={s.pincode} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, "") })} />
                </Field>
              </div>
            </div>
          </Section>
        )}

        {step === 1 && (
          <Section title="Brand & apps" text="The school's colour themes its admin panel and its own parent app. The school can upload its logo later.">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="grid gap-5">
                <Field label="Brand colour">
                  <ColorPicker value={s.brandColor} onChange={(brandColor) => set({ brandColor })} />
                </Field>
                <Field label="Branded parent app name" hint="Shown in the app store and on the parent's home screen.">
                  <Input value={s.brandedAppName} placeholder={`${display} app`} onChange={(e) => set({ brandedAppName: e.target.value })} />
                </Field>
                <Field label="Admin sub-domain" error={errors.subdomain} hint="Leave empty to use the school code.">
                  <div className="flex items-center rounded-lg border border-input bg-card pr-3 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
                    <input
                      value={s.subdomain}
                      onChange={(e) => set({ subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                      placeholder={s.code.toLowerCase() || "school"}
                      className="h-10 min-w-0 flex-1 rounded-l-lg bg-transparent px-3 text-sm outline-none"
                    />
                    <span className="text-sm text-muted-foreground">.vps.school</span>
                  </div>
                </Field>
                <div className="rounded-xl bg-muted/60 p-3.5 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">App clients created automatically</p>
                  <ul className="mt-1.5 space-y-1">
                    <li>• Branded parent app <span className="font-mono">family-{s.code || "CODE"}</span> — this school only</li>
                    <li>• Listed in the common VPS parent app (all schools)</li>
                    <li>• Teachers use the common teacher app</li>
                  </ul>
                </div>
              </div>
              <PhonePreview name={display} color={s.brandColor} appName={s.brandedAppName || `${display} app`} />
            </div>
          </Section>
        )}

        {step === 2 && (
          <Section title="Plan & modules" text="Pick a plan; you can switch individual modules on or off for this school.">
            <div className="grid gap-3 sm:grid-cols-3">
              {plans.map((pl) => (
                <button
                  key={pl.key}
                  type="button"
                  onClick={() => set({ planKey: pl.key, modules: pl.modules })}
                  className={cn(
                    "relative rounded-2xl border p-4 text-left transition hover:border-primary/50",
                    s.planKey === pl.key && "border-primary bg-primary/[0.04] ring-4 ring-primary/10",
                  )}
                >
                  {pl.key === "premium" && <Crown className="absolute right-3 top-3 size-4 text-warning" />}
                  <p className="font-semibold">{pl.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{pl.description}</p>
                  <p className="mt-3 text-xs font-medium text-primary">{pl.modules.length} modules</p>
                </button>
              ))}
            </div>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              {modules.map((m) => {
                const on = s.modules.includes(m.key);
                const inPlan = plan?.modules.includes(m.key);
                return (
                  <label key={m.key} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:bg-muted/40", on && "border-primary/30 bg-primary/[0.03]")}>
                    <Checkbox
                      className="mt-1"
                      checked={on}
                      onCheckedChange={(v) => set({ modules: v ? [...s.modules, m.key] : s.modules.filter((x) => x !== m.key) })}
                    />
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", on ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                      <ModuleIcon name={m.icon} className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {m.name}
                        {on && !inPlan && <span className="rounded-full bg-warning-soft px-1.5 text-[10px] font-semibold text-warning">Add-on</span>}
                      </span>
                      <span className="block text-xs text-muted-foreground">{m.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </Section>
        )}

        {step === 3 && (
          <Section title="First principal" text="They get a temporary password by SMS and set up the rest of the school with a guided checklist.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" required error={errors.pName} className="sm:col-span-2">
                <Input autoFocus value={p.name} placeholder="e.g. Dr. Kavita Rao" onChange={(e) => setP({ ...p, name: e.target.value })} />
              </Field>
              <Field label="Mobile number" required error={errors.pMobile} hint="Used for the one-time code at every admin login.">
                <div className="flex items-center rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
                  <span className="border-r px-3 text-sm text-muted-foreground">+91</span>
                  <input
                    value={p.mobile}
                    inputMode="numeric"
                    maxLength={10}
                    onChange={(e) => setP({ ...p, mobile: e.target.value.replace(/\D/g, "") })}
                    className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
                  />
                </div>
              </Field>
              <Field label="Email" required error={errors.pEmail} hint="Their username for the admin panel.">
                <Input value={p.email} type="email" onChange={(e) => setP({ ...p, email: e.target.value })} placeholder="principal@school.edu.in" />
              </Field>
            </div>
          </Section>
        )}

        {step === 4 && (
          <Section title="Review & create" text="Check everything once. You can change the profile, plan and modules later.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Summary title="School" onEdit={() => setStep(0)}>
                <p className="font-medium">{s.name}</p>
                <p className="text-muted-foreground">
                  Code <span className="font-mono">{s.code}</span> · {s.board}
                </p>
                <p className="text-muted-foreground">{[s.city, s.state].filter(Boolean).join(", ") || "No address yet"}</p>
              </Summary>
              <Summary title="Brand & apps" onEdit={() => setStep(1)}>
                <p className="flex items-center gap-2">
                  <span className="size-4 rounded-full" style={{ background: s.brandColor }} /> {s.brandedAppName || `${display} app`}
                </p>
                <p className="text-muted-foreground">{(s.subdomain || s.code.toLowerCase()) + ".vps.school"}</p>
              </Summary>
              <Summary title="Plan" onEdit={() => setStep(2)}>
                <p className="font-medium">{plan?.name}</p>
                <p className="text-muted-foreground">{s.modules.length} modules on</p>
              </Summary>
              <Summary title="Principal" onEdit={() => setStep(3)}>
                <p className="font-medium">{p.name}</p>
                <p className="text-muted-foreground">
                  +91 {p.mobile} · {p.email}
                </p>
              </Summary>
            </div>
            <div className="mt-5 rounded-xl border border-info/20 bg-info-soft/50 p-4 text-sm">
              <p className="font-medium">What happens next</p>
              <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-muted-foreground">
                <li>The school, its modules, default roles and app clients are created.</li>
                <li>The principal receives the school code and a temporary password by SMS.</li>
                <li>They sign in and follow the setup checklist, then press “Go live”.</li>
              </ol>
            </div>
            {serverError && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{serverError}</p>}
          </Section>
        )}

        <div className="mt-8 flex items-center justify-between border-t pt-5">
          <Button variant="ghost" onClick={() => setStep((x) => Math.max(0, x - 1))} disabled={step === 0 || pending}>
            <ArrowLeft /> Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={next}>
              Continue <ArrowRight />
            </Button>
          ) : (
            <Button onClick={submit} loading={pending} size="lg">
              <Rocket /> Create school
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="animate-slide-up">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">{text}</p>
      {children}
    </div>
  );
}

function Summary({ title, onEdit, children }: { title: string; onEdit: () => void; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-4 text-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
        <button type="button" onClick={onEdit} className="text-xs font-medium text-primary hover:underline">
          Edit
        </button>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function PhonePreview({ name, color, appName }: { name: string; color: string; appName: string }) {
  const fg = readableOn(color);
  return (
    <div className="mx-auto w-[220px]">
      <div className="rounded-[2rem] border-[6px] border-foreground/85 bg-background p-2 shadow-lifted">
        <div className="overflow-hidden rounded-[1.4rem] border bg-background">
          <div className="flex items-center gap-2 px-3 pb-2 pt-4">
            <span className="flex size-7 items-center justify-center rounded-lg text-[10px] font-bold" style={{ background: color, color: fg }}>
              {initials(name)}
            </span>
            <span className="truncate text-[11px] font-semibold">{appName}</span>
          </div>
          <div className="mx-3 rounded-xl p-3" style={{ background: color, color: fg }}>
            <p className="text-[9px] opacity-80">Today</p>
            <p className="text-xs font-semibold">Aarav · Class 5-A</p>
            <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[9px]">
              <CheckCircle2 className="size-2.5" /> Present
            </p>
          </div>
          <div className="space-y-1.5 p-3">
            {["Homework", "Notices", "Results"].map((x) => (
              <div key={x} className="flex items-center gap-2 rounded-lg border p-2">
                <span className="size-4 rounded" style={{ background: `color-mix(in oklch, ${color} 18%, transparent)` }} />
                <span className="text-[10px] font-medium">{x}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-around border-t py-2">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="size-3 rounded" style={{ background: i === 0 ? color : "var(--muted)" }} />
            ))}
          </div>
        </div>
      </div>
      <p className="mt-2 flex items-center justify-center gap-1 text-xs text-muted-foreground">
        <Smartphone className="size-3" /> Parent app preview
      </p>
    </div>
  );
}

function Success({
  data,
  name,
  brandColor,
}: {
  data: { schoolId: string; code: string; principal: { name: string; email: string | null; mobile: string }; tempPassword: string | null; existingAccount: boolean };
  name: string;
  brandColor: string;
}) {
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    toast.success("Copied");
  };
  const rows = [
    { label: "School code", value: data.code, mono: true },
    { label: "Login", value: data.principal.email ?? "", mono: false },
    ...(data.tempPassword ? [{ label: "Temporary password", value: data.tempPassword, mono: true }] : []),
  ];
  return (
    <Card className="mx-auto max-w-xl overflow-hidden p-0 animate-slide-up">
      <div className="px-8 pb-6 pt-10 text-center" style={{ background: `linear-gradient(180deg, color-mix(in oklch, ${brandColor} 14%, transparent), transparent)` }}>
        <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-success text-white shadow-lg">
          <Check className="size-7" />
        </span>
        <h2 className="mt-4 text-xl font-semibold tracking-tight">{name} is on VPS</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.existingAccount && !data.tempPassword
            ? `${data.principal.mobile} already has a VPS account (${data.principal.name}). They sign in with their existing password — we sent them the new school code by SMS.`
            : `We sent ${data.principal.name}'s login details by SMS to ${data.principal.mobile}. Share them again only through a trusted channel.`}
        </p>
      </div>
      <div className="space-y-2 px-8 pb-2">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-3 rounded-xl border px-4 py-3">
            <KeyRound className="size-4 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{r.label}</p>
              <p className={cn("truncate text-sm font-medium", r.mono && "font-mono tracking-wide")}>{r.value}</p>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => copy(r.value)} aria-label={`Copy ${r.label}`}>
              <Copy />
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 px-8 py-6 sm:flex-row">
        <Button asChild className="flex-1">
          <Link href={`/platform/schools/${data.schoolId}`}>Open school</Link>
        </Button>
        <Button variant="outline" className="flex-1" onClick={() => window.location.reload()}>
          Onboard another
        </Button>
      </div>
    </Card>
  );
}
