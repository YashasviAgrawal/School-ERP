"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CircleUserRound, Home, Info, Loader2, Plus, Smartphone, Sparkles, Trash2, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Avatar } from "@/components/ui/misc";
import { admitStudentAction, lookupGuardianAction } from "@/server/core/people/actions";
import { cn } from "@/lib/utils";
import type { SectionOption } from "./student-table";

type Relation = "father" | "mother" | "guardian";
type Lookup = { exists: boolean; name: string | null; children: { name: string; classLabel: string | null; address: { addressLine: string | null; city: string | null; state: string | null; pincode: string | null } }[] };
type Guardian = { key: string; relation: Relation; name: string; mobile: string; occupation: string; lookup: Lookup | null; looking: boolean };

const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const REL_LABEL: Record<Relation, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };
const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
const validMobile = (s: string) => /^[6-9]\d{9}$/.test(digits(s));

function Card({ icon: Icon, title, description, children, action }: { icon: typeof Users; title: string; description?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-soft sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-4" />
          </div>
          <div>
            <h2 className="font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Segmented<T extends string>({ value, onChange, options, label }: { value: T | ""; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-10 w-full rounded-lg border bg-muted/40 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("flex-1 rounded-md text-sm font-medium transition", value === o.value ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function AdmitForm({ sections, suggestedAdmissionNo, today, sessionName }: { sections: SectionOption[]; suggestedAdmissionNo: string; today: string; sessionName: string }) {
  const router = useRouter();
  const [s, setS] = React.useState({ firstName: "", lastName: "", gender: "" as "" | "male" | "female" | "other", dateOfBirth: "", bloodGroup: "", sectionId: "", admissionNo: suggestedAdmissionNo, admissionDate: today, addressLine: "", city: "", state: "", pincode: "" });
  const [guardians, setGuardians] = React.useState<Guardian[]>([
    { key: "f", relation: "father", name: "", mobile: "", occupation: "", lookup: null, looking: false },
    { key: "m", relation: "mother", name: "", mobile: "", occupation: "", lookup: null, looking: false },
  ]);
  const [primary, setPrimary] = React.useState("f");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = (k: keyof typeof s) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setS((x) => ({ ...x, [k]: e.target.value }));
  const setG = (key: string, patch: Partial<Guardian>) => setGuardians((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)));
  const byClass = sections.reduce<Record<string, SectionOption[]>>((acc, x) => ((acc[x.className] ??= []).push(x), acc), {});

  const lookup = async (g: Guardian) => {
    if (!validMobile(g.mobile)) return setG(g.key, { lookup: null });
    setG(g.key, { looking: true });
    const res = await lookupGuardianAction(g.mobile);
    const found = res.ok && res.data ? (res.data as Lookup) : null;
    setGuardians((gs) => gs.map((x) => (x.key === g.key ? { ...x, looking: false, lookup: found, name: x.name || (found?.name ?? "") } : x)));
  };

  const sibling = guardians.flatMap((g) => g.lookup?.children ?? []);
  const siblingAddress = sibling.find((c) => c.address.addressLine || c.address.city)?.address;
  const filled = guardians.filter((g) => g.mobile.trim());
  const newLogins = filled.filter((g) => validMobile(g.mobile) && !g.lookup?.exists).length;
  const section = sections.find((x) => x.id === s.sectionId);
  const name = [s.firstName, s.lastName].filter(Boolean).join(" ");

  const submit = (another: boolean) =>
    start(async () => {
      setError(null);
      if (!s.firstName.trim()) return void setError("Enter the student's first name.");
      const bad = filled.find((g) => !validMobile(g.mobile));
      if (bad) return void setError(`${REL_LABEL[bad.relation]}'s mobile number should have 10 digits.`);
      const missingName = filled.find((g) => g.name.trim().length < 2);
      if (missingName) return void setError(`Enter the ${REL_LABEL[missingName.relation].toLowerCase()}'s name.`);
      const res = await admitStudentAction({
        firstName: s.firstName,
        lastName: s.lastName || null,
        gender: s.gender || null,
        dateOfBirth: s.dateOfBirth || null,
        bloodGroup: (s.bloodGroup || null) as never,
        sectionId: s.sectionId || null,
        admissionNo: s.admissionNo || null,
        admissionDate: s.admissionDate || null,
        addressLine: s.addressLine || null,
        city: s.city || null,
        state: s.state || null,
        pincode: s.pincode || null,
        guardians: filled.map((g) => ({ relation: g.relation, name: g.name, mobile: g.mobile, occupation: g.occupation || null, isPrimary: g.key === primary || filled.length === 1 })),
      });
      if (!res.ok) return void setError(res.error.message);
      toast.success(`${s.firstName} is admitted (${res.data.admissionNo})`, {
        description: res.data.parentsLinked
          ? `${res.data.parentsLinked} parent login${res.data.parentsLinked === 1 ? "" : "s"}${res.data.parentsCreated ? ` · ${res.data.parentsCreated} new — they get an SMS` : " · already on the app"}`
          : "Add a parent's mobile so they can sign in.",
      });
      if (another) {
        router.refresh();
        setS((x) => ({ ...x, firstName: "", dateOfBirth: "", gender: "", bloodGroup: "", admissionNo: nextNo(res.data.admissionNo) }));
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else router.push(`/admin/students/${res.data.id}`);
    });

  return (
    <div className="grid gap-6 pb-24 lg:grid-cols-[1fr_300px]">
      <div className="grid gap-5">
        <Card icon={CircleUserRound} title="Student">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" required>
              <Input value={s.firstName} onChange={set("firstName")} autoFocus autoComplete="off" />
            </Field>
            <Field label="Last name">
              <Input value={s.lastName} onChange={set("lastName")} autoComplete="off" />
            </Field>
            <Field label="Gender">
              <Segmented
                label="Gender"
                value={s.gender}
                onChange={(v) => setS((x) => ({ ...x, gender: v }))}
                options={[
                  { value: "male", label: "Boy" },
                  { value: "female", label: "Girl" },
                  { value: "other", label: "Other" },
                ]}
              />
            </Field>
            <div className="grid grid-cols-[1fr_110px] gap-3">
              <Field label="Date of birth">
                <Input type="date" value={s.dateOfBirth} max={today} onChange={set("dateOfBirth")} />
              </Field>
              <Field label="Blood group">
                <Select value={s.bloodGroup} onChange={set("bloodGroup")}>
                  <option value="">—</option>
                  {BLOOD.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        </Card>

        <Card icon={Sparkles} title="Class & admission" description={`Placement in ${sessionName}.`}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Class & section" hint={!sections.length ? "Add sections for this year first" : undefined}>
              <Select value={s.sectionId} onChange={set("sectionId")}>
                <option value="">Not yet</option>
                {Object.entries(byClass).map(([cls, list]) => (
                  <optgroup key={cls} label={cls}>
                    {list.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Admission no." hint="Next in your series">
              <Input value={s.admissionNo} onChange={set("admissionNo")} className="tabular-nums" />
            </Field>
            <Field label="Admission date">
              <Input type="date" value={s.admissionDate} onChange={set("admissionDate")} />
            </Field>
          </div>
        </Card>

        <Card
          icon={Users}
          title="Parents & guardians"
          description="Each mobile number becomes a login for the parent app. Brothers and sisters share one."
          action={
            guardians.length < 3 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setGuardians((gs) => [...gs, { key: `g${Date.now()}`, relation: "guardian", name: "", mobile: "", occupation: "", lookup: null, looking: false }])}
              >
                <Plus /> Guardian
              </Button>
            )
          }
        >
          <div className="grid gap-4">
            {guardians.map((g) => (
              <div key={g.key} className={cn("rounded-xl border p-4 transition", primary === g.key && g.mobile ? "border-primary/40 bg-primary/[0.03]" : "bg-muted/20")}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {g.relation === "guardian" ? (
                      <Select value={g.relation} onChange={(e) => setG(g.key, { relation: e.target.value as Relation })} className="h-8 w-32 text-sm" aria-label="Relation">
                        <option value="guardian">Guardian</option>
                        <option value="father">Father</option>
                        <option value="mother">Mother</option>
                      </Select>
                    ) : (
                      <p className="text-sm font-semibold">{REL_LABEL[g.relation]}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <label className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition", primary === g.key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>
                      <input type="radio" name="primary" className="sr-only" checked={primary === g.key} onChange={() => setPrimary(g.key)} />
                      {primary === g.key && <Check className="size-3" />} Main contact
                    </label>
                    {g.relation === "guardian" && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove guardian" onClick={() => setGuardians((gs) => gs.filter((x) => x.key !== g.key))}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_0.8fr]">
                  <Field label="Mobile">
                    <div className="relative">
                      <Smartphone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        inputMode="numeric"
                        className="pl-9 tabular-nums"
                        placeholder="10-digit mobile"
                        value={g.mobile}
                        onChange={(e) => setG(g.key, { mobile: e.target.value, lookup: null })}
                        onBlur={() => lookup(g)}
                        aria-invalid={g.mobile.trim() !== "" && !validMobile(g.mobile)}
                      />
                      {g.looking && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
                    </div>
                  </Field>
                  <Field label="Name">
                    <Input value={g.name} onChange={(e) => setG(g.key, { name: e.target.value })} autoComplete="off" />
                  </Field>
                  <Field label="Occupation">
                    <Input value={g.occupation} onChange={(e) => setG(g.key, { occupation: e.target.value })} autoComplete="off" />
                  </Field>
                </div>
                {g.lookup?.exists && g.lookup.children.length > 0 && (
                  <div className="mt-3 flex items-start gap-3 rounded-lg border border-success/30 bg-success-soft/60 px-3 py-2.5 text-sm">
                    <Users className="mt-0.5 size-4 shrink-0 text-success" />
                    <p>
                      <span className="font-medium">Sibling found.</span> This number already belongs to the parent of{" "}
                      {g.lookup.children.map((c, i) => (
                        <span key={i} className="font-medium">
                          {i > 0 && ", "}
                          {c.name}
                          {c.classLabel && ` (${c.classLabel})`}
                        </span>
                      ))}
                      . {s.firstName || "This child"} will be added to the same login.
                    </p>
                  </div>
                )}
                {g.lookup?.exists && !g.lookup.children.length && (
                  <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                    <Info className="size-3.5" /> Already has a VPS login — they’ll see this child in the same app.
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card
          icon={Home}
          title="Address"
          action={
            siblingAddress && (
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={() => setS((x) => ({ ...x, addressLine: siblingAddress.addressLine ?? "", city: siblingAddress.city ?? "", state: siblingAddress.state ?? "", pincode: siblingAddress.pincode ?? "" }))}
              >
                Same as sibling
              </Button>
            )
          }
        >
          <div className="grid gap-4 sm:grid-cols-6">
            <Field label="Address" className="sm:col-span-6">
              <Input value={s.addressLine} onChange={set("addressLine")} placeholder="House no., street, area" />
            </Field>
            <Field label="City" className="sm:col-span-2">
              <Input value={s.city} onChange={set("city")} />
            </Field>
            <Field label="State" className="sm:col-span-2">
              <Input value={s.state} onChange={set("state")} />
            </Field>
            <Field label="PIN code" className="sm:col-span-2">
              <Input inputMode="numeric" maxLength={6} value={s.pincode} onChange={set("pincode")} />
            </Field>
          </div>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <div className="rounded-2xl border bg-card p-5 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Admission summary</p>
          <div className="mt-4 flex items-center gap-3">
            <Avatar name={name || "New student"} size={48} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{name || "New student"}</p>
              <p className="text-sm text-muted-foreground">{section ? `${section.label} · ${sessionName}` : "No class yet"}</p>
            </div>
          </div>
          <ul className="mt-5 grid gap-2.5 text-sm">
            <li className="flex items-center justify-between">
              <span className="text-muted-foreground">Admission no.</span>
              <span className="font-medium tabular-nums">{s.admissionNo || "Automatic"}</span>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-muted-foreground">Parent logins</span>
              <span className="font-medium">{filled.length || "None"}</span>
            </li>
            {newLogins > 0 && (
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">New accounts</span>
                <span className="font-medium">{newLogins} · SMS sent</span>
              </li>
            )}
            {sibling.length > 0 && (
              <li className="flex items-center justify-between">
                <span className="text-muted-foreground">Siblings</span>
                <span className="font-medium">{[...new Set(sibling.map((c) => c.name.split(" ")[0]))].join(", ")}</span>
              </li>
            )}
          </ul>
          {!filled.length && <p className="mt-4 rounded-lg bg-warning-soft/70 px-3 py-2 text-xs">Without a parent mobile, nobody can see this child in the app yet. You can add one later.</p>}
        </div>
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 backdrop-blur-xl lg:left-64">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-3">
          <p className="flex-1 truncate text-sm text-danger">{error}</p>
          <Button variant="outline" loading={pending} onClick={() => submit(true)}>
            Admit & add another
          </Button>
          <Button loading={pending} onClick={() => submit(false)}>
            <UserPlus /> Admit student
          </Button>
        </div>
      </div>
    </div>
  );
}

function nextNo(no: string) {
  const m = /^(.*?)(\d+)$/.exec(no);
  return m ? `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length, "0")}` : "";
}
