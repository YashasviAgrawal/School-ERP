"use client";
import * as React from "react";
import { Building2, Languages, Smartphone } from "lucide-react";
import { PrivacyContact, privacyNotice, type NoticeLocale, type PrivacySummary } from "@erp/contracts";
import { Button, Card, Field, Input, PageHeader, Skeleton, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { useSession } from "@/lib/session";
import { ErrorState, RequirePermission } from "../page-state";
import { PrivacyTabs } from "./shared";

export function PrivacyNoticePage() {
  return (
    <RequirePermission permission="privacy.manage">
      <Notice />
    </RequirePermission>
  );
}

type Form = { name: string; phone: string; email: string };
const empty: Form = { name: "", phone: "", email: "" };

function Notice() {
  const { me } = useSession();
  const { data, error, reload, setData } = useApi<PrivacySummary>("/privacy");
  const [form, setForm] = React.useState<Form>(empty);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState<"save" | "office" | null>(null);
  const [locale, setLocale] = React.useState<NoticeLocale>("en");

  // the saved contact fills the form once it arrives
  const [loaded, setLoaded] = React.useState<PrivacySummary | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    if (!loaded) setForm(data.contact ? { name: data.contact.name, phone: data.contact.phone ?? "", email: data.contact.email ?? "" } : empty);
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const saved = data?.contact ?? null;
  const dirty = JSON.stringify(form) !== JSON.stringify(saved ? { name: saved.name, phone: saved.phone ?? "", email: saved.email ?? "" } : empty);

  const save = async (contact: Form | null) => {
    let body: PrivacyContact | null = null;
    if (contact) {
      const v = check(PrivacyContact, contact);
      if (!v.ok) return setErrors(v.errors);
      body = v.data;
    }
    setErrors({});
    setBusy(contact ? "save" : "office");
    try {
      const fresh = await api.put<PrivacySummary>("/privacy/contact", { contact: body });
      setData(fresh);
      setLoaded(fresh);
      setForm(fresh.contact ? { name: fresh.contact.name, phone: fresh.contact.phone ?? "", email: fresh.contact.email ?? "" } : empty);
      toast.success(contact ? "Privacy contact saved" : "The school office is the contact again", {
        description: "Parents see it in the notice straight away.",
      });
    } catch (e) {
      const fields = apiFieldErrors(e);
      if (fields) setErrors(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/^contact\./, ""), v])));
      else toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  // the notice as parents will read it, with what is typed so far
  const preview = PrivacyContact.safeParse(form);
  const sections = privacyNotice(me?.school.name ?? "Your school", preview.success ? preview.data : saved, locale);

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Settings"
        title="Privacy"
        description="What parents have agreed to, what families have asked about their data, and who has opened a child's record."
      />
      <PrivacyTabs />

      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-6">
          <Card className="p-6">
            <h2 className="font-semibold">Who families contact</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Named in the notice for questions and complaints about their data. Leave it as the school office, or name a person.
            </p>
            {!data ? (
              <Skeleton className="mt-5 h-52 rounded-xl" />
            ) : (
              <form
                className="mt-5 grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(form);
                }}
              >
                <Field label="Name or designation" error={errors.name}>
                  <Input value={form.name} onChange={set("name")} maxLength={80} placeholder="e.g. Mrs. Rao, School Office" aria-label="Name or designation" />
                </Field>
                <Field label="Phone" error={errors.phone} hint="Optional">
                  <Input value={form.phone} onChange={set("phone")} inputMode="tel" placeholder="98290 12345" aria-label="Phone" />
                </Field>
                <Field label="Email" error={errors.email} hint="Optional">
                  <Input value={form.email} onChange={set("email")} type="email" placeholder="office@school.in" aria-label="Email" />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" loading={busy === "save"} disabled={!dirty || !form.name.trim()}>
                    Save contact
                  </Button>
                  {saved && (
                    <Button type="button" variant="ghost" onClick={() => void save(null)} loading={busy === "office"}>
                      <Building2 /> Use the school office
                    </Button>
                  )}
                </div>
              </form>
            )}
          </Card>

          <Card className="p-6 text-sm">
            <h2 className="font-semibold">How parents see it</h2>
            <ul className="mt-3 space-y-3 text-muted-foreground">
              <li className="flex gap-3">
                <Smartphone className="mt-0.5 size-4 shrink-0 text-primary-ink" />
                The first time a parent opens the app, they read this and tap Accept before anything else. The date and their phone are kept.
              </li>
              <li className="flex gap-3">
                <Languages className="mt-0.5 size-4 shrink-0 text-primary-ink" />
                In English or Hindi, as they choose in the app. They can read it again any time from Account, then Privacy.
              </li>
            </ul>
            {data && (
              <p className="mt-4 rounded-xl bg-muted/50 px-4 py-3">
                Version <b>{data.version}</b>: accepted by {data.accepted} of {data.parents} parents.
              </p>
            )}
          </Card>
        </div>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b px-6 py-4">
            <div>
              <h2 className="font-semibold">{locale === "hi" ? "गोपनीयता सूचना" : "Privacy notice"}</h2>
              <p className="text-xs text-muted-foreground">As parents read it in the app</p>
            </div>
            <div className="inline-flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Language">
              {(
                [
                  ["en", "English"],
                  ["hi", "हिन्दी"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={locale === k}
                  onClick={() => setLocale(k)}
                  className={cn(
                    "h-8 rounded-lg px-3 text-sm font-medium text-muted-foreground transition",
                    locale === k && "bg-card text-foreground shadow-soft",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-5 px-6 py-6" lang={locale}>
            {sections.map((s) => (
              <section key={s.heading}>
                <h3 className="font-semibold">{s.heading}</h3>
                <p className="mt-1 leading-relaxed text-foreground/80">{s.body}</p>
              </section>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
