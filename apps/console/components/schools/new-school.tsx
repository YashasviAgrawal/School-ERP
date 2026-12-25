"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Building2, Check, CircleCheck, CircleX, ImageUp, Layers, Loader2, Palette, PartyPopper, UserRound } from "lucide-react";
import { BOARDS, FirstAdmin, Hex, MODULES, SchoolCode, SchoolSlug, formatPhone, type CreatedSchool, type ModuleKey, type PlanView } from "@erp/contracts";
import { Button, Card, CardContent, Field, Input, PageHeader, Select, Skeleton, brandStyle, cn, toast } from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { api, errorMessage, isApiError } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { ColorChoice, Note, number } from "../bits";
import { CredentialsCard } from "../credentials";
import { RequireRole } from "../page-state";
import { FeaturePicker } from "./feature-picker";

const STEPS = [
  { key: "school", label: "School", icon: Building2 },
  { key: "plan", label: "Plan", icon: Layers },
  { key: "brand", label: "Brand", icon: Palette },
  { key: "admin", label: "First admin", icon: UserRound },
  { key: "review", label: "Review", icon: Check },
] as const;

const STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

type Form = {
  name: string;
  code: string;
  slug: string;
  board: string;
  city: string;
  state: string;
  pincode: string;
  planId: string;
  /** pick the school's features by hand instead of taking all of the plan's */
  customize: boolean;
  /** the features ticked, when chosen by hand (starts as the plan's) */
  modules: ModuleKey[];
  status: "trial" | "active";
  color: string;
  appName: string;
  adminName: string;
  adminEmail: string;
  adminPhone: string;
};

const EMPTY: Form = {
  name: "",
  code: "",
  slug: "",
  board: "CBSE",
  city: "",
  state: "",
  pincode: "",
  planId: "",
  customize: false,
  modules: [],
  status: "trial",
  color: "#4338ca",
  appName: "",
  adminName: "",
  adminEmail: "",
  adminPhone: "",
};

/** "St. Anthony's Senior Secondary School, Jaipur" → code STANTHONYS, address st-anthonys */
function suggest(name: string) {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w && !/^(the|school|senior|secondary|public|higher|of|and|sr|sec)$/i.test(w));
  const code = words.join("").toUpperCase().slice(0, 12);
  const slug = words.slice(0, 3).join("-").toLowerCase().slice(0, 40);
  return { code, slug };
}

type Availability = { code: boolean | null; slug: boolean | null; adminUrl: string | null };

export function NewSchool() {
  return (
    <RequireRole roles={["super_admin", "onboarding"]}>
      <Wizard />
    </RequireRole>
  );
}

function Wizard() {
  const [step, setStep] = React.useState(0);
  const [f, setF] = React.useState<Form>(EMPTY);
  const [touched, setTouched] = React.useState({ code: false, slug: false });
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [created, setCreated] = React.useState<CreatedSchool | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const plans = useApi<PlanView[]>("/platform/plans");
  const avail = useAvailability(f.code, f.slug);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((prev) => {
      const next = { ...prev, [k]: v };
      // suggest the code and address from the name until someone edits them
      if (k === "name") {
        const s = suggest(String(v));
        if (!touched.code) next.code = s.code;
        if (!touched.slug) next.slug = s.slug;
      }
      return next;
    });
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const activePlans = (plans.data ?? []).filter((p) => p.active);
  const plan = activePlans.find((p) => p.id === f.planId);

  /** Picking a plan starts the hand-picked features from that plan's. */
  const pickPlan = (p: PlanView) => {
    setF((prev) => ({ ...prev, planId: p.id, modules: p.modules as ModuleKey[] }));
    setErrors((e) => ({ ...e, planId: undefined, modules: undefined }));
  };
  const toggleModule = (m: ModuleKey, on: boolean) => {
    setF((prev) => ({ ...prev, modules: on ? [...prev.modules, m] : prev.modules.filter((x) => x !== m) }));
    setErrors((e) => ({ ...e, modules: undefined }));
  };

  const validate = (i: number) => {
    const e: Partial<Record<keyof Form, string>> = {};
    if (i === 0) {
      if (f.name.trim().length < 3) e.name = "Enter the school's name.";
      const c = SchoolCode.safeParse(f.code);
      if (!c.success) e.code = c.error.issues[0]?.message;
      else if (avail.data?.code === false) e.code = "Another school already uses this code.";
      const s = SchoolSlug.safeParse(f.slug);
      if (!s.success) e.slug = s.error.issues[0]?.message;
      else if (avail.data?.slug === false) e.slug = "Another school already uses this address.";
      if (f.pincode && !/^\d{6}$/.test(f.pincode.trim())) e.pincode = "Use the 6-digit PIN code.";
    }
    if (i === 1 && !f.planId) e.planId = "Pick a plan.";
    if (i === 1 && f.planId && f.customize && f.modules.length === 0) e.modules = "Pick at least one feature, or switch off choosing by hand.";
    if (i === 2) {
      if (!Hex.safeParse(f.color).success) e.color = "Use a colour like #4338ca.";
      if (f.appName.length > 40) e.appName = "Use at most 40 characters.";
    }
    if (i === 3) {
      const a = FirstAdmin.safeParse({ name: f.adminName, email: f.adminEmail, phone: f.adminPhone });
      if (!a.success) {
        for (const issue of a.error.issues) {
          const key = issue.path[0] === "name" ? "adminName" : issue.path[0] === "phone" ? "adminPhone" : "adminEmail";
          e[key] ??= issue.message;
        }
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const card = React.useRef<HTMLDivElement>(null);
  /** Brings the first problem into view: on a long step it can be off screen. */
  const showProblem = () =>
    requestAnimationFrame(() => card.current?.querySelector('[aria-invalid="true"], [data-problem]')?.scrollIntoView({ block: "center", behavior: "smooth" }));

  const next = () => {
    if (!validate(step)) return showProblem();
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const create = async () => {
    for (let i = 0; i < 4; i++) {
      if (!validate(i)) {
        setStep(i);
        return showProblem();
      }
    }
    setBusy(true);
    setServerError(null);
    try {
      const r = await api.post<CreatedSchool>("/platform/schools", {
        name: f.name,
        code: f.code,
        slug: f.slug,
        board: f.board || undefined,
        address: { city: f.city || undefined, state: f.state || undefined, pincode: f.pincode || undefined },
        planId: f.planId,
        modules: f.customize ? f.modules : undefined,
        status: f.status,
        brand: { color: f.color, appName: f.appName || undefined },
        admin: { name: f.adminName, email: f.adminEmail, phone: f.adminPhone },
      });
      setCreated(r);
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (isApiError(e, "CODE_TAKEN") || isApiError(e, "SLUG_TAKEN")) {
        setStep(0);
        setErrors(isApiError(e, "CODE_TAKEN") ? { code: errorMessage(e) } : { slug: errorMessage(e) });
      } else if (isApiError(e, "EMAIL_TAKEN") || isApiError(e, "PERSON_MISMATCH") || isApiError(e, "PERSON_INACTIVE")) {
        setStep(3);
        setErrors({ adminEmail: errorMessage(e) });
      } else setServerError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (created)
    return (
      <Created
        result={created}
        onAnother={() => {
          setCreated(null);
          setF(EMPTY);
          setTouched({ code: false, slug: false });
          setStep(0);
        }}
      />
    );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Schools"
        title="Set up a new school"
        description="Five short steps. The school's roles are made for it, and its first admin gets a temporary password to pass on."
      />

      <ol className="mb-6 grid grid-cols-5 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s.key}>
            <button
              type="button"
              disabled={i > step}
              onClick={() => setStep(i)}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex w-full flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-medium transition sm:flex-row sm:justify-center sm:text-sm",
                i === step ? "border-primary-ink bg-primary/5 text-primary-ink" : i < step ? "text-foreground hover:bg-muted" : "text-muted-foreground opacity-70",
              )}
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full text-[11px]",
                  i < step ? "bg-success text-white" : i === step ? "bg-primary text-primary-foreground" : "bg-muted",
                )}
              >
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className="truncate">{s.label}</span>
            </button>
          </li>
        ))}
      </ol>

      <Card ref={card}>
        <CardContent className="space-y-6 p-6 sm:p-8">
          {step === 0 && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="School name" error={errors.name} className="sm:col-span-2" required>
                <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="St. Anthony's Senior Secondary School" autoFocus />
              </Field>
              <Field label="School code" htmlFor="school-code" hint="People type it in the common app to find the school." error={errors.code} required>
                <div className="relative">
                  <Input
                    id="school-code"
                    value={f.code}
                    onChange={(e) => {
                      setTouched((t) => ({ ...t, code: true }));
                      set("code", e.target.value.toUpperCase());
                    }}
                    className="pr-9 font-mono uppercase"
                    placeholder="STANTHONY"
                  />
                  <AvailabilityIcon loading={avail.loading} free={SchoolCode.safeParse(f.code).success ? avail.data?.code : null} />
                </div>
              </Field>
              <Field
                label="Admin panel address"
                htmlFor="school-slug"
                hint={avail.data?.adminUrl ? <span className="font-mono">{avail.data.adminUrl}</span> : "Small letters, digits and dashes."}
                error={errors.slug}
                required
              >
                <div className="relative">
                  <Input
                    id="school-slug"
                    value={f.slug}
                    onChange={(e) => {
                      setTouched((t) => ({ ...t, slug: true }));
                      set("slug", e.target.value.toLowerCase());
                    }}
                    className="pr-9 font-mono"
                    placeholder="st-anthony"
                  />
                  <AvailabilityIcon loading={avail.loading} free={SchoolSlug.safeParse(f.slug).success ? avail.data?.slug : null} />
                </div>
              </Field>
              <Field label="Board">
                <Select value={f.board} onChange={(e) => set("board", e.target.value)}>
                  {BOARDS.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
              </Field>
              <Field label="City">
                <Input value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="Jaipur" />
              </Field>
              <Field label="State">
                <Input value={f.state} onChange={(e) => set("state", e.target.value)} list="states" placeholder="Rajasthan" />
              </Field>
              <datalist id="states">
                {STATES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <Field label="PIN code" error={errors.pincode}>
                <Input
                  value={f.pincode}
                  onChange={(e) => set("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  placeholder="302001"
                />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              {errors.planId && (
                <div data-problem>
                  <Note tone="danger">{errors.planId}</Note>
                </div>
              )}
              {!plans.data ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <Skeleton className="h-48 rounded-xl" />
                  <Skeleton className="h-48 rounded-xl" />
                </div>
              ) : activePlans.length === 0 ? (
                <Note tone="warning" title="No plans yet">
                  A super admin needs to make a plan first, on the Plans page.
                </Note>
              ) : (
                <div className="grid gap-4 md:grid-cols-2" role="radiogroup" aria-label="Plan">
                  {activePlans.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={f.planId === p.id}
                      onClick={() => pickPlan(p)}
                      className={cn(
                        "rounded-xl border p-5 text-left transition hover:border-primary-ink/40",
                        f.planId === p.id && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold">{p.name}</div>
                          {p.description && <div className="mt-0.5 text-sm text-muted-foreground">{p.description}</div>}
                        </div>
                        <span
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-full border",
                            f.planId === p.id && "border-primary bg-primary text-primary-foreground",
                          )}
                        >
                          {f.planId === p.id && <Check className="size-3" />}
                        </span>
                      </div>
                      <ul className="mt-4 space-y-1.5 text-sm">
                        {p.modules.map((m) => (
                          <li key={m} className="flex items-center gap-2">
                            <Check className="size-3.5 text-success" /> {MODULES[m as ModuleKey] ?? m}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-4 text-xs text-muted-foreground">
                        {p.limits.students ? `Up to ${number(p.limits.students)} students` : "No student limit"}
                        {p.limits.smsPerMonth !== undefined ? ` · ${number(p.limits.smsPerMonth)} SMS a month` : ""}
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {plan && (
                <FeaturePicker
                  planName={plan.name}
                  planModules={plan.modules}
                  customize={f.customize}
                  modules={f.modules}
                  error={errors.modules}
                  onCustomize={(on) => {
                    // switching on starts from the plan's features
                    setF((prev) => ({ ...prev, customize: on, modules: on ? (plan.modules as ModuleKey[]) : prev.modules }));
                    setErrors((e) => ({ ...e, modules: undefined }));
                  }}
                  onToggle={toggleModule}
                  onReset={() => setF((prev) => ({ ...prev, modules: plan.modules as ModuleKey[] }))}
                />
              )}
              <div>
                <div className="mb-2 text-sm font-medium">Start the school as</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      { v: "trial", title: "Trial", text: "Set up and try it out. Take it live from the school's page." },
                      { v: "active", title: "Live", text: "The school starts using it straight away." },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.v}
                      type="button"
                      onClick={() => set("status", o.v)}
                      className={cn(
                        "rounded-xl border p-4 text-left text-sm transition hover:border-primary-ink/40",
                        f.status === o.v && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
                      )}
                    >
                      <div className="font-medium">{o.title}</div>
                      <div className="mt-0.5 text-muted-foreground">{o.text}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_260px]">
              <div className="space-y-5">
                <Field label="School colour" hint="Used in the admin panel, the app and on receipts." error={errors.color}>
                  <ColorChoice value={f.color} onChange={(c) => set("color", c)} />
                </Field>
                <Field
                  label="App name"
                  hint="The name under the icon if the school gets its own branded app. Leave empty to use the common app."
                  error={errors.appName}
                >
                  <Input value={f.appName} onChange={(e) => set("appName", e.target.value)} maxLength={40} placeholder="St. Anthony's" />
                </Field>
                <Note tone="info">
                  <span className="inline-flex items-center gap-1.5">
                    <ImageUp className="size-4" /> The logo is added on the school&apos;s page once it is created.
                  </span>
                </Note>
              </div>
              <BrandPreview name={f.name || "Your school"} color={f.color} appName={f.appName} />
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <p className="text-sm text-muted-foreground">
                The person who will run the school&apos;s admin panel. Someone who already has an account (at another school) keeps their password; anyone new
                gets a temporary password.
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Name" error={errors.adminName} className="sm:col-span-2" required>
                  <Input value={f.adminName} onChange={(e) => set("adminName", e.target.value)} placeholder="Priya Sharma" autoFocus />
                </Field>
                <Field label="Email" error={errors.adminEmail}>
                  <Input type="email" value={f.adminEmail} onChange={(e) => set("adminEmail", e.target.value)} placeholder="principal@school.in" />
                </Field>
                <Field label="Mobile number" hint="Either is enough to sign in; both is best." error={errors.adminPhone}>
                  <Input value={f.adminPhone} onChange={(e) => set("adminPhone", e.target.value)} inputMode="tel" placeholder="98100 00001" />
                </Field>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="flex items-center gap-4 rounded-xl border p-4" style={brandStyle(f.color)}>
                <SchoolMark name={f.name} className="size-12 text-base" />
                <div className="min-w-0">
                  <div className="truncate text-lg font-semibold">{f.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">
                    {f.code} · {avail.data?.adminUrl ?? f.slug}
                  </div>
                </div>
              </div>
              <dl className="divide-y rounded-xl border px-4">
                <ReviewLine label="Board and place" onEdit={() => setStep(0)}>
                  {[f.board, f.city, f.state, f.pincode].filter(Boolean).join(", ") || "Not given"}
                </ReviewLine>
                <ReviewLine label="Plan" onEdit={() => setStep(1)}>
                  {plan?.name ?? "None"} · starts as {f.status === "trial" ? "a trial" : "live"}
                </ReviewLine>
                <ReviewLine label="Features" onEdit={() => setStep(1)}>
                  {f.customize ? (
                    <>
                      <span className="font-medium">Chosen by hand:</span> {f.modules.map((m) => MODULES[m]).join(", ")}
                    </>
                  ) : (
                    `All of ${plan?.name ?? "the plan"}'s ${plan?.modules.length ?? 0} features`
                  )}
                </ReviewLine>
                <ReviewLine label="Brand" onEdit={() => setStep(2)}>
                  <span className="inline-flex items-center gap-2">
                    <span className="size-3.5 rounded-full" style={{ backgroundColor: f.color }} /> {f.color.toUpperCase()}
                    {f.appName && ` · app name ${f.appName}`}
                  </span>
                </ReviewLine>
                <ReviewLine label="First admin" onEdit={() => setStep(3)}>
                  {f.adminName} · {[f.adminEmail, f.adminPhone && formatPhone(f.adminPhone)].filter(Boolean).join(", ")}
                </ReviewLine>
              </dl>
              {serverError && <Note tone="danger">{serverError}</Note>}
            </div>
          )}

          <div className="flex items-center justify-between border-t pt-5">
            {step === 0 ? (
              <Button asChild variant="ghost">
                <Link href="/schools">Cancel</Link>
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
                <ArrowLeft /> Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button onClick={next}>
                Continue <ArrowRight />
              </Button>
            ) : (
              <Button onClick={() => void create()} loading={busy}>
                Create the school
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/** Checks the code and address while they are typed, after a short pause. */
function useAvailability(code: string, slug: string) {
  const [q, setQ] = React.useState<{ code?: string; slug?: string }>({});
  React.useEffect(() => {
    const t = setTimeout(
      () =>
        setQ({
          code: SchoolCode.safeParse(code).success ? code.trim().toUpperCase() : undefined,
          slug: SchoolSlug.safeParse(slug).success ? slug.trim().toLowerCase() : undefined,
        }),
      350,
    );
    return () => clearTimeout(t);
  }, [code, slug]);
  return useApi<Availability>(q.code || q.slug ? "/platform/schools/availability" : null, q);
}

function AvailabilityIcon({ loading, free }: { loading: boolean; free: boolean | null | undefined }) {
  const cls = "absolute right-3 top-1/2 size-4 -translate-y-1/2";
  if (free === null || free === undefined) return null;
  if (loading) return <Loader2 className={cn(cls, "animate-spin text-muted-foreground")} />;
  return free ? (
    <CircleCheck className={cn(cls, "text-success")} aria-label="Free to use" />
  ) : (
    <CircleX className={cn(cls, "text-danger")} aria-label="Already used" />
  );
}

function ReviewLine({ label, children, onEdit }: { label: string; children: React.ReactNode; onEdit: () => void }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-sm">{children}</dd>
      </div>
      <button type="button" onClick={onEdit} className="text-xs font-medium text-primary-ink hover:underline">
        Edit
      </button>
    </div>
  );
}

/** How the school's colour looks in the app and on the admin panel. */
function BrandPreview({ name, color, appName }: { name: string; color: string; appName: string }) {
  const valid = Hex.safeParse(color).success;
  return (
    <div className="mx-auto w-[240px]" style={brandStyle(valid ? color : "#4338ca")} aria-label="Preview">
      <div className="rounded-[2rem] border-[6px] border-foreground/85 bg-background p-3 shadow-lifted">
        <div className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-foreground/15" />
        <div className="flex items-center gap-2">
          <SchoolMark name={name} className="size-8 text-xs" />
          <div className="min-w-0 text-xs font-semibold leading-tight">
            <div className="truncate">{appName || name}</div>
            <div className="font-normal text-muted-foreground">Good morning</div>
          </div>
        </div>
        <div className="brand-gradient mt-3 rounded-2xl p-3 text-xs">
          <div className="opacity-80">Today</div>
          <div className="mt-1 text-sm font-semibold">Present · 8:02 am</div>
        </div>
        <div className="mt-2 space-y-1.5">
          {["Homework", "Notices", "Fees"].map((t) => (
            <div key={t} className="flex items-center gap-2 rounded-lg border p-2 text-[11px]">
              <span className="size-2 rounded-full bg-[var(--brand)]" /> {t}
            </div>
          ))}
        </div>
        <div className="mt-3 rounded-lg bg-[var(--brand)] py-1.5 text-center text-[11px] font-semibold text-[var(--brand-foreground)]">Open</div>
      </div>
    </div>
  );
}

function Created({ result, onAnother }: { result: CreatedSchool; onAnother: () => void }) {
  const s = result.school;
  React.useEffect(() => {
    toast.success(`${s.name} is set up`);
  }, [s.name]);
  return (
    <div className="mx-auto max-w-2xl animate-fade-in">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-success-soft text-success">
          <PartyPopper className="size-7" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{s.name} is ready</h1>
        <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
          The school, its seven roles and its first admin are set up{s.status === "trial" ? " as a trial" : ""}. Pass these sign-in details on now: the password
          isn&apos;t shown again.
        </p>
      </div>
      <CredentialsCard credentials={result.admin} schoolName={s.name} adminUrl={s.adminUrl} />
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
        <Button variant="outline" onClick={onAnother}>
          Set up another school
        </Button>
        <Button asChild>
          <Link href={`/schools/${s.id}`}>
            Open {s.name.split(" ")[0]}&apos;s page <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
