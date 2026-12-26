"use client";
import * as React from "react";
import { BellRing, Check, Copy, CreditCard, Hash, KeyRound, ShieldCheck, Timer } from "lucide-react";
import {
  FeeSettingsBody,
  GATEWAY_LABEL,
  GatewayBody,
  fineFor,
  lateFineText,
  addDays,
  rupees,
  type FeeSettingsView,
  type GatewayProvider,
  type LateFineMode,
  type ReminderSettings,
} from "@erp/contracts";
import { Badge, Button, Card, Field, Input, PageHeader, Skeleton, cn, pluralize, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { RupeeInput } from "./shared";

export function FeeSettingsPage() {
  return (
    <RequirePermission permission="fees.manage">
      <Settings />
    </RequirePermission>
  );
}

type Form = {
  mode: LateFineMode;
  amount: string;
  graceDays: string;
  max: string;
  reminders: Record<keyof ReminderSettings, string>;
  receiptPrefix: string;
};

const toForm = (s: FeeSettingsView): Form => ({
  mode: s.lateFine.mode,
  amount: s.lateFine.amount ? String(s.lateFine.amount) : "",
  graceDays: String(s.lateFine.graceDays),
  max: s.lateFine.max ? String(s.lateFine.max) : "",
  reminders: {
    beforeDays: String(s.reminders.beforeDays),
    overdueEvery: String(s.reminders.overdueEvery),
    overdueMax: String(s.reminders.overdueMax),
    perFamilyMonthly: String(s.reminders.perFamilyMonthly),
  },
  receiptPrefix: s.receiptPrefix,
});

const num = (v: string) => (v.trim() === "" ? 0 : /^\d+$/.test(v.trim()) ? Number(v) : NaN);

function Settings() {
  const { data, error, reload, setData } = useApi<FeeSettingsView>("/fees/settings");
  const [form, setForm] = React.useState<Form | null>(null);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);

  const [loaded, setLoaded] = React.useState<FeeSettingsView | null>(null);
  if (data && data !== loaded) {
    setLoaded(data);
    setForm(toForm(data));
  }

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;

  const header = (
    <>
      <PageHeader
        title="Fee settings"
        description="The late fine, when reminders go to families, how receipts are numbered, and how families pay in the app."
        actions={
          data?.updatedAt && (
            <span className="text-xs text-muted-foreground">
              Last changed {formatDateTime(data.updatedAt)}
              {data.updatedByName ? ` by ${data.updatedByName}` : ""}
            </span>
          )
        }
      />
    </>
  );
  if (!data || !form)
    return (
      <div>
        {header}
        <Skeleton className="h-96" />
      </div>
    );

  const body = {
    lateFine: { mode: form.mode, amount: num(form.amount), graceDays: num(form.graceDays), max: form.mode === "per_day" ? num(form.max) : 0 },
    reminders: Object.fromEntries(Object.entries(form.reminders).map(([k, v]) => [k, num(v)])) as ReminderSettings,
    receiptPrefix: form.receiptPrefix,
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(data));
  const set = (patch: Partial<Form>) => setForm((f) => f && { ...f, ...patch });
  const setR = (k: keyof ReminderSettings, v: string) => setForm((f) => f && { ...f, reminders: { ...f.reminders, [k]: v.replace(/[^\d]/g, "") } });
  const valid = !Number.isNaN(body.lateFine.amount) && !Number.isNaN(body.lateFine.graceDays) && !Number.isNaN(body.lateFine.max);

  const save = async () => {
    const c = check(FeeSettingsBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      setData(await api.put<FeeSettingsView>("/fees/settings", body));
      setErrors({});
      toast.success("Fee settings saved");
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  // what the rule does to an instalment paid 20 days late
  const sampleDue = "2026-04-10";
  const sample = valid ? fineFor(body.lateFine, sampleDue, addDays(sampleDue, 20)).amount : 0;
  const r = body.reminders;

  return (
    <div className="pb-10">
      {header}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card className="space-y-5 p-5">
            <SectionTitle icon={Timer} title="Late fine" text="Grows after the due date and stops on the day the instalment is paid off." />
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Late fine">
              {(["none", "flat", "per_day"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={form.mode === m}
                  onClick={() => set({ mode: m })}
                  className={cn(
                    "h-9 rounded-lg text-sm font-medium text-muted-foreground transition",
                    form.mode === m && "bg-card text-foreground shadow-soft",
                  )}
                >
                  {m === "none" ? "None" : m === "flat" ? "Fixed" : "Per day"}
                </button>
              ))}
            </div>
            {form.mode !== "none" && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={form.mode === "flat" ? "Fine" : "Fine a day"} htmlFor="fine-amount" error={errors["lateFine.amount"]}>
                  <RupeeInput id="fine-amount" value={form.amount} onChange={(e) => set({ amount: e.target.value.replace(/[^\d]/g, "") })} placeholder="50" />
                </Field>
                <Field label="Days of grace" error={errors["lateFine.graceDays"]}>
                  <Input
                    value={form.graceDays}
                    onChange={(e) => set({ graceDays: e.target.value.replace(/[^\d]/g, "") })}
                    inputMode="numeric"
                    className="tabular-nums"
                  />
                </Field>
                {form.mode === "per_day" && (
                  <Field label="At most" htmlFor="fine-max" hint="Leave empty for no cap." error={errors["lateFine.max"]}>
                    <RupeeInput id="fine-max" value={form.max} onChange={(e) => set({ max: e.target.value.replace(/[^\d]/g, "") })} placeholder="1000" />
                  </Field>
                )}
              </div>
            )}
            <Preview>
              {valid ? lateFineText(body.lateFine) : "Enter whole numbers."}
              {valid && form.mode !== "none" && body.lateFine.amount > 0 && (
                <span className="block text-xs opacity-80">Paid 20 days late, an instalment gets a fine of {rupees(sample)}.</span>
              )}
            </Preview>
          </Card>

          <Card className="space-y-5 p-5">
            <SectionTitle
              icon={BellRing}
              title="Reminders"
              text="Sent each morning to parents in the app, by SMS and WhatsApp as the notification settings say. The office can also send one by hand."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Days before the due date" hint="0 for none." error={errors["reminders.beforeDays"]}>
                <Input value={form.reminders.beforeDays} onChange={(e) => setR("beforeDays", e.target.value)} inputMode="numeric" className="tabular-nums" />
              </Field>
              <Field label="While overdue, every" hint="Days. 0 for none." error={errors["reminders.overdueEvery"]}>
                <Input
                  value={form.reminders.overdueEvery}
                  onChange={(e) => setR("overdueEvery", e.target.value)}
                  inputMode="numeric"
                  className="tabular-nums"
                />
              </Field>
              <Field label="Overdue reminders per instalment" error={errors["reminders.overdueMax"]}>
                <Input value={form.reminders.overdueMax} onChange={(e) => setR("overdueMax", e.target.value)} inputMode="numeric" className="tabular-nums" />
              </Field>
              <Field label="Most to one family in 30 days" hint="Automatic and by hand together." error={errors["reminders.perFamilyMonthly"]}>
                <Input
                  value={form.reminders.perFamilyMonthly}
                  onChange={(e) => setR("perFamilyMonthly", e.target.value)}
                  inputMode="numeric"
                  className="tabular-nums"
                />
              </Field>
            </div>
            <Preview>
              {[
                r.beforeDays > 0 ? `${pluralize(r.beforeDays, "day")} before each due date` : "None before the due date",
                r.overdueEvery > 0 && r.overdueMax > 0
                  ? `then every ${pluralize(r.overdueEvery, "day")} while overdue, up to ${pluralize(r.overdueMax, "time")}`
                  : "none while overdue",
              ].join("; ")}
              .<span className="block text-xs opacity-80">No family gets more than {pluralize(r.perFamilyMonthly || 0, "fee reminder")} in 30 days.</span>
            </Preview>
          </Card>

          <Card className="space-y-5 p-5">
            <SectionTitle icon={Hash} title="Receipt numbers" text="Numbered in order for each year. A cancelled receipt keeps its number." />
            <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-end">
              <Field label="Starts with" error={errors.receiptPrefix}>
                <Input
                  value={form.receiptPrefix}
                  onChange={(e) => set({ receiptPrefix: e.target.value.toUpperCase() })}
                  maxLength={12}
                  className="font-mono uppercase"
                />
              </Field>
              <p className="pb-2.5 text-sm text-muted-foreground">
                The next one looks like <span className="font-mono font-medium text-foreground">{form.receiptPrefix || "R"}/2026-27/00042</span>
              </p>
            </div>
          </Card>

          {errors._ && <Note tone="danger">{errors._}</Note>}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={!dirty || busy}
              onClick={() => {
                setForm(toForm(data));
                setErrors({});
              }}
            >
              Undo changes
            </Button>
            <Button onClick={save} loading={busy} disabled={!dirty}>
              Save settings
            </Button>
          </div>
        </div>

        <Gateway settings={data} onSaved={setData} />
      </div>
    </div>
  );
}

function SectionTitle({ icon: Icon, title, text }: { icon: typeof Timer; title: string; text: string }) {
  return (
    <div className="flex gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-soft-foreground">
        <Icon className="size-4" />
      </span>
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function Preview({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-primary-ink/15 bg-primary/5 px-3.5 py-2.5 text-sm font-medium text-primary-ink">{children}</div>;
}

function Gateway({ settings, onSaved }: { settings: FeeSettingsView; onSaved: (s: FeeSettingsView) => void }) {
  const g = settings.gateway;
  const [provider, setProvider] = React.useState<GatewayProvider>(g.provider);
  const [keyId, setKeyId] = React.useState(g.keyId ?? "");
  const [keySecret, setKeySecret] = React.useState("");
  const [webhookSecret, setWebhookSecret] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const [loaded, setLoaded] = React.useState(settings);
  if (settings !== loaded) {
    setLoaded(settings);
    setProvider(settings.gateway.provider);
    setKeyId(settings.gateway.keyId ?? "");
    setKeySecret("");
    setWebhookSecret("");
  }

  const options: GatewayProvider[] = ["off", ...(g.testAllowed || g.provider === "test" ? (["test"] as const) : []), "razorpay"];
  const dirty = provider !== g.provider || (provider === "razorpay" && (keyId !== (g.keyId ?? "") || keySecret !== "" || webhookSecret !== ""));

  const save = async () => {
    const body = {
      provider,
      ...(provider === "razorpay" ? { keyId: keyId.trim(), keySecret: keySecret.trim() || null, webhookSecret: webhookSecret.trim() || null } : {}),
    };
    const c = check(GatewayBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      onSaved(await api.put<FeeSettingsView>("/fees/settings/gateway", body));
      setErrors({});
      toast.success(provider === "off" ? "Online payment is off" : `Online payment through ${GATEWAY_LABEL[provider]}`);
    } catch (e) {
      setErrors(apiFieldErrors(e) ?? { _: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard?.writeText(g.webhookUrl).catch(() => null);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <Card className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <SectionTitle
            icon={CreditCard}
            title="Paying in the app"
            text="Families pay from the app with UPI, cards or net banking. The money settles to the school's own account."
          />
          <Badge tone={g.provider === "off" ? "neutral" : g.provider === "test" ? "warning" : "success"} dot className="shrink-0">
            {g.provider === "off" ? "Off" : g.provider === "test" ? "Test" : "Live"}
          </Badge>
        </div>

        <div className="space-y-2" role="radiogroup" aria-label="Payment gateway">
          {options.map((p) => (
            <label
              key={p}
              className={cn(
                "flex cursor-pointer gap-3 rounded-xl border px-3.5 py-3 transition hover:bg-muted/40",
                provider === p && "border-primary-ink bg-primary/5 ring-2 ring-primary-ink/15",
              )}
            >
              <input type="radio" name="gateway" className="mt-1 accent-[var(--primary)]" checked={provider === p} onChange={() => setProvider(p)} />
              <span>
                <span className="block text-sm font-medium">{GATEWAY_LABEL[p]}</span>
                <span className="block text-xs text-muted-foreground">
                  {p === "off"
                    ? "Families see what they owe and pay at the school office."
                    : p === "test"
                      ? "For trying the flow on a development server. No real money moves."
                      : "The school's own Razorpay account. Fees reach the school's bank directly."}
                </span>
              </span>
            </label>
          ))}
        </div>

        {provider === "razorpay" && (
          <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
            <Field label="Key Id" error={errors.keyId} hint="Razorpay Dashboard, Account & Settings, API keys.">
              <Input value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="rzp_live_..." className="font-mono" autoComplete="off" />
            </Field>
            <Field
              label="Key Secret"
              error={errors.keySecret}
              hint={g.secretSet ? "Saved. Enter a new one only to change it." : "Shown once by Razorpay when the key is made."}
            >
              <Input
                type="password"
                value={keySecret}
                onChange={(e) => setKeySecret(e.target.value)}
                placeholder={g.secretSet ? "••••••••••••" : ""}
                autoComplete="new-password"
                className="font-mono"
              />
            </Field>
            <Field
              label="Webhook secret"
              error={errors.webhookSecret}
              hint={g.webhookSet ? "Saved. Enter a new one only to change it." : "The secret you give the webhook below."}
            >
              <Input
                type="password"
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder={g.webhookSet ? "••••••••••••" : ""}
                autoComplete="new-password"
                className="font-mono"
              />
            </Field>
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium">Webhook URL</p>
              <div className="flex gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border bg-card px-3 py-2 text-xs leading-5">{g.webhookUrl}</code>
                <Button type="button" variant="outline" size="icon" onClick={() => void copy()} aria-label="Copy the webhook URL">
                  {copied ? <Check /> : <Copy />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                In Razorpay, under Webhooks, add this URL with the events payment.captured, payment.failed and order.paid, and the same secret. Payments are
                also checked every few minutes, so none is missed if a webhook is late.
              </p>
            </div>
          </div>
        )}

        {errors._ && <Note tone="danger">{errors._}</Note>}
        <div className="flex justify-end">
          <Button onClick={save} loading={busy} disabled={!dirty}>
            <KeyRound /> Save payment settings
          </Button>
        </div>
      </Card>

      <Card className="flex gap-3 p-5 text-sm">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" />
        <div className="space-y-1 text-muted-foreground">
          <p className="font-medium text-foreground">How the keys are kept</p>
          <p>
            The secrets are locked with the server&apos;s key as soon as they are saved, and never shown again, not even here. Every change is in the audit log.
          </p>
          <p>Every payment is checked with Razorpay before a receipt is made, and one payment makes exactly one receipt.</p>
        </div>
      </Card>
    </div>
  );
}
