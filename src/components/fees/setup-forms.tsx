"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, BadgePercent, CheckCircle2, Copy, CreditCard, FlaskConical, KeyRound, Pencil, Plus, ReceiptText, Save, ShieldCheck, Tags, Timer } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import { Field, Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { APPLIES_SHORT, inr } from "@/components/fees/bits";
import { archiveConcessionAction, archiveHeadAction, saveConcessionAction, saveFeeSettingsAction, saveGatewayAction, saveHeadAction } from "@/server/modules/fees/actions";
import { fmtDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Res = { ok: true; data?: unknown } | { ok: false; error: { message: string } };
function useRun() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const run = (fn: () => Promise<Res>, done: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error.message);
      toast.success(done);
      after?.();
      router.refresh();
    });
  return [pending, run] as const;
}

function Section({ icon: Icon, title, description, action, children, id }: { icon: React.ElementType; title: string; description: string; action?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <Card id={id} className="scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b p-5">
        <div className="flex gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <div>
            <h2 className="font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/* ------------------------------------------------------------------- heads */

const KINDS = [
  { value: "tuition", label: "Tuition" },
  { value: "admission", label: "Admission" },
  { value: "exam", label: "Exam" },
  { value: "transport", label: "Transport" },
  { value: "other", label: "Other" },
];
type HeadRow = { id: string; name: string; kind: string; applies: string; archived: boolean };

export function HeadsCard({ heads, canManage }: { heads: HeadRow[]; canManage: boolean }) {
  const [edit, setEdit] = React.useState<HeadRow | "new" | null>(null);
  const [pending, run] = useRun();
  const live = heads.filter((h) => !h.archived && h.kind !== "late_fine");
  const retired = heads.filter((h) => h.archived);
  return (
    <Section
      icon={Tags}
      title="Fee heads"
      description="The kinds of fee you charge. Each becomes a row in every class's structure."
      action={
        canManage && (
          <Button size="sm" variant="outline" onClick={() => setEdit("new")}>
            <Plus /> Add head
          </Button>
        )
      }
    >
      <ul className="divide-y" data-testid="heads">
        {live.map((h) => (
          <li key={h.id} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{h.name}</p>
              <p className="text-xs text-muted-foreground">{APPLIES_SHORT[h.applies]}</p>
            </div>
            <Badge>{KINDS.find((k) => k.value === h.kind)?.label ?? h.kind}</Badge>
            {canManage && (
              <div className="flex">
                <Button variant="ghost" size="icon" aria-label={`Change ${h.name}`} onClick={() => setEdit(h)}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Retire ${h.name}`} disabled={pending} onClick={() => run(() => archiveHeadAction(h.id, true), `${h.name} retired`)}>
                  <Archive />
                </Button>
              </div>
            )}
          </li>
        ))}
        <li className="flex items-center gap-3 px-5 py-3 text-sm text-muted-foreground">
          <Timer className="size-4" /> Late fine is worked out on its own, from the settings below.
        </li>
        {retired.map((h) => (
          <li key={h.id} className="flex items-center gap-3 px-5 py-2.5 text-sm text-muted-foreground">
            <span className="flex-1 line-through">{h.name}</span>
            <span className="text-xs">Retired</span>
            {canManage && (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => archiveHeadAction(h.id, false), `${h.name} is back`)}>
                <ArchiveRestore /> Bring back
              </Button>
            )}
          </li>
        ))}
      </ul>
      {edit && <HeadDialog head={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function HeadDialog({ head, onClose }: { head: HeadRow | null; onClose: () => void }) {
  const [name, setName] = React.useState(head?.name ?? "");
  const [kind, setKind] = React.useState(head?.kind ?? "other");
  const [applies, setApplies] = React.useState(head?.applies ?? "all");
  const [pending, run] = useRun();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => saveHeadAction(head?.id ?? null, { name, kind: kind as "other", applies: applies as "all" }), head ? "Fee head saved" : `${name} added`, onClose);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{head ? `Change ${head.name}` : "Add a fee head"}</DialogTitle>
            <DialogDescription>Smart class fee, library fee, annual charges: anything you list separately on the receipt.</DialogDescription>
          </DialogHeader>
          <Field label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus placeholder="Smart class fee" />
          </Field>
          <Field label="Kind">
            <Select value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Who pays it</legend>
            {(["all", "new_admissions", "opted"] as const).map((a) => (
              <label key={a} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition hover:border-primary/50", applies === a && "border-primary bg-primary/5")}>
                <input type="radio" name="applies" value={a} checked={applies === a} onChange={() => setApplies(a)} className="mt-1 accent-[var(--color-primary)]" />
                <span className="text-sm">
                  <span className="block font-medium">{APPLIES_SHORT[a]}</span>
                  <span className="text-xs text-muted-foreground">
                    {a === "all" ? "Everyone in the class." : a === "new_admissions" ? "Only students joining the school this session." : "Only students the office adds it for, like transport. Their amount can differ."}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              <Save /> Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------- concessions */

type ConcRow = { id: string; name: string; mode: "percent" | "amount"; value: number; headIds: string[]; students: number; archived: boolean };

export function ConcessionsCard({ concessions, heads, canManage }: { concessions: ConcRow[]; heads: HeadRow[]; canManage: boolean }) {
  const [edit, setEdit] = React.useState<ConcRow | "new" | null>(null);
  const [pending, run] = useRun();
  const headName = new Map(heads.map((h) => [h.id, h.name]));
  const usable = heads.filter((h) => h.kind !== "late_fine" && !h.archived);
  return (
    <Section
      icon={BadgePercent}
      title="Concessions"
      description="Sibling, staff ward, merit. Give them to students from the student's fee page."
      action={
        canManage && (
          <Button size="sm" variant="outline" onClick={() => setEdit("new")}>
            <Plus /> Add concession
          </Button>
        )
      }
    >
      {concessions.length ? (
        <ul className="divide-y" data-testid="concessions">
          {concessions.map((c) => (
            <li key={c.id} className={cn("flex items-center gap-3 px-5 py-3", c.archived && "text-muted-foreground")}>
              <div className="min-w-0 flex-1">
                <p className={cn("font-medium", c.archived && "line-through")}>{c.name}</p>
                <p className="text-xs text-muted-foreground">
                  {c.mode === "percent" ? `${c.value}% off` : `${inr(c.value)} off each instalment`} · {c.headIds.length ? c.headIds.map((h) => headName.get(h) ?? "a head").join(", ") : "every fee"}
                </p>
              </div>
              <span className="text-xs text-muted-foreground">
                {c.students} student{c.students === 1 ? "" : "s"}
              </span>
              {canManage && (
                <div className="flex">
                  {!c.archived && (
                    <Button variant="ghost" size="icon" aria-label={`Change ${c.name}`} onClick={() => setEdit(c)}>
                      <Pencil />
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" aria-label={c.archived ? `Bring back ${c.name}` : `Retire ${c.name}`} disabled={pending} onClick={() => run(() => archiveConcessionAction(c.id, !c.archived), c.archived ? `${c.name} is back` : `${c.name} retired. Students who have it keep it.`)}>
                    {c.archived ? <ArchiveRestore /> : <Archive />}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-muted-foreground">No concessions yet. A common one is 10% off tuition for a second child.</p>
      )}
      {edit && <ConcessionDialog c={edit === "new" ? null : edit} heads={usable} onClose={() => setEdit(null)} />}
    </Section>
  );
}

function ConcessionDialog({ c, heads, onClose }: { c: ConcRow | null; heads: HeadRow[]; onClose: () => void }) {
  const [name, setName] = React.useState(c?.name ?? "");
  const [mode, setMode] = React.useState<"percent" | "amount">(c?.mode ?? "percent");
  const [value, setValue] = React.useState(c ? String(c.value) : "");
  const [picked, setPicked] = React.useState<Set<string>>(new Set(c?.headIds ?? []));
  const [pending, run] = useRun();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => saveConcessionAction(c?.id ?? null, { name, mode, value: Number(value) || 0, headIds: [...picked] }), c ? "Concession saved" : `${name} added`, onClose);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{c ? `Change ${c.name}` : "Add a concession"}</DialogTitle>
            <DialogDescription>Percentages add up when a student has more than one. A fixed amount comes off each instalment.</DialogDescription>
          </DialogHeader>
          <Field label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus placeholder="Sibling concession" />
          </Field>
          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <Field label="Kind">
              <Select value={mode} onChange={(e) => setMode(e.target.value as "percent")}>
                <option value="percent">Percentage off</option>
                <option value="amount">Fixed amount off</option>
              </Select>
            </Field>
            <Field label={mode === "percent" ? "Percent" : "Rupees"} required>
              <Input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 7))} placeholder={mode === "percent" ? "10" : "500"} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">On which fees</legend>
            <p className="mb-2 text-xs text-muted-foreground">Pick none for every fee.</p>
            <div className="grid grid-cols-2 gap-1.5">
              {heads.map((h) => (
                <label key={h.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
                  <Checkbox checked={picked.has(h.id)} onCheckedChange={() => setPicked((p) => (p.has(h.id) ? (p.delete(h.id), new Set(p)) : new Set(p.add(h.id))))} />
                  {h.name}
                </label>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              <Save /> Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------------------------------------- settings */

type FeeSettings = { receiptPrefix: string; lateFine: { mode: "none" | "flat" | "per_day"; amount: number; graceDays: number; max: number }; reminderDaysBefore: number; overdueReminder: boolean };

export function SettingsCard({ initial, schoolCode, sessionName, canManage }: { initial: FeeSettings; schoolCode: string; sessionName: string; canManage: boolean }) {
  const [s, setS] = React.useState(initial);
  const [pending, run] = useRun();
  const num = (v: string) => Number(v.replace(/\D/g, "").slice(0, 7)) || 0;
  const fine = s.lateFine;
  const setFine = (p: Partial<FeeSettings["lateFine"]>) => setS((x) => ({ ...x, lateFine: { ...x.lateFine, ...p } }));
  const example =
    fine.mode === "none"
      ? "No fine is charged."
      : fine.mode === "flat"
        ? `${inr(fine.amount)} once an instalment is ${fine.graceDays ? `more than ${fine.graceDays} day${fine.graceDays === 1 ? "" : "s"}` : "a day"} late.`
        : `${inr(fine.amount)} a day after ${fine.graceDays ? `${fine.graceDays} day${fine.graceDays === 1 ? "" : "s"} of grace` : "the due date"}${fine.max ? `, at most ${inr(fine.max)}` : ""}. Ten days late: ${inr(Math.min(fine.max || Infinity, Math.max(0, 10 - fine.graceDays) * fine.amount))}.`;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => saveFeeSettingsAction(s), "Fee settings saved");
  };
  return (
    <Section icon={ReceiptText} title="Receipts, fines and reminders" description="How receipts are numbered, the late fine, and when parents are reminded.">
      <form onSubmit={save} className="space-y-6 p-5">
        <fieldset disabled={!canManage} className="space-y-6">
          <Field label="Receipt number prefix" hint={`Receipts read ${s.receiptPrefix || schoolCode}/${sessionName}/00001, counting up without gaps each session.`}>
            <Input value={s.receiptPrefix} onChange={(e) => setS({ ...s, receiptPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 16) })} placeholder={schoolCode} className="max-w-48" />
          </Field>
          <div>
            <p className="mb-2 text-sm font-medium">Late fine</p>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Late fine">
              {(
                [
                  ["none", "No late fine"],
                  ["flat", "One-time amount"],
                  ["per_day", "Per day late"],
                ] as const
              ).map(([m, label]) => (
                <button key={m} type="button" role="radio" aria-checked={fine.mode === m} onClick={() => setFine({ mode: m })} className={cn("rounded-xl border p-3 text-left text-sm font-medium transition hover:border-primary/50 disabled:opacity-60", fine.mode === m && "border-primary bg-primary/5 ring-1 ring-primary")}>
                  {label}
                </button>
              ))}
            </div>
            {fine.mode !== "none" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label={fine.mode === "flat" ? "Fine (Rs.)" : "Per day (Rs.)"}>
                  <Input inputMode="numeric" value={fine.amount || ""} onChange={(e) => setFine({ amount: num(e.target.value) })} />
                </Field>
                <Field label="Grace days">
                  <Input inputMode="numeric" value={fine.graceDays || ""} placeholder="0" onChange={(e) => setFine({ graceDays: Math.min(90, num(e.target.value)) })} />
                </Field>
                {fine.mode === "per_day" && (
                  <Field label="At most (Rs.)" hint="0 for no limit">
                    <Input inputMode="numeric" value={fine.max || ""} placeholder="0" onChange={(e) => setFine({ max: num(e.target.value) })} />
                  </Field>
                )}
              </div>
            )}
            <p className="mt-2 text-sm text-muted-foreground">{example} The fine stops counting once the instalment is paid; the office can waive it when collecting.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Remind parents before the due date" hint="Sent in the app, once per instalment, between 9 am and 8 pm.">
              <Select value={String(s.reminderDaysBefore)} onChange={(e) => setS({ ...s, reminderDaysBefore: Number(e.target.value) })}>
                <option value="0">Don&apos;t remind before</option>
                {[1, 2, 3, 5, 7, 10, 15].map((d) => (
                  <option key={d} value={d}>
                    {d} day{d === 1 ? "" : "s"} before
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-start justify-between gap-3 rounded-xl border p-3">
              <span className="text-sm">
                <span className="block font-medium">Remind once when overdue</span>
                <span className="text-xs text-muted-foreground">The day after the due date, if anything is unpaid.</span>
              </span>
              <Switch checked={s.overdueReminder} onCheckedChange={(v) => setS({ ...s, overdueReminder: v })} />
            </label>
          </div>
        </fieldset>
        {canManage && (
          <div className="flex justify-end">
            <Button type="submit" loading={pending} data-testid="save-fee-settings">
              <Save /> Save settings
            </Button>
          </div>
        )}
      </form>
    </Section>
  );
}

/* ---------------------------------------------------------- online payment */

type Gateway = { provider: "razorpay" | "test"; keyId: string | null; enabled: boolean; hasSecret: boolean; hasWebhookSecret: boolean; updatedAt: string; updatedByName: string | null } | null;

export function OnlineCard({ gateway, webhookUrl, testAllowed, secretsReady, canManage, timeZone }: { gateway: Gateway; webhookUrl: string; testAllowed: boolean; secretsReady: boolean; canManage: boolean; timeZone: string }) {
  const [provider, setProvider] = React.useState<"razorpay" | "test">(gateway?.provider === "test" && testAllowed ? "test" : "razorpay");
  const [keyId, setKeyId] = React.useState(gateway?.provider === "razorpay" ? (gateway.keyId ?? "") : "");
  const [keySecret, setKeySecret] = React.useState("");
  const [webhookSecret, setWebhookSecret] = React.useState("");
  const [enabled, setEnabled] = React.useState(gateway?.enabled ?? true);
  const [pending, run] = useRun();
  const live = gateway?.enabled && (gateway.provider === "test" ? testAllowed : gateway.hasSecret);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(
      () => saveGatewayAction(provider === "test" ? { provider: "test", enabled } : { provider: "razorpay", keyId, keySecret: keySecret || null, webhookSecret: webhookSecret || null, enabled }),
      enabled ? "Online payment is on" : "Online payment saved, switched off",
      () => (setKeySecret(""), setWebhookSecret("")),
    );
  };
  return (
    <Section
      id="online"
      icon={CreditCard}
      title="Online payment"
      description="Parents pay from the app by UPI, card or net banking, straight into the school's own Razorpay account."
      action={live ? <Badge tone="success" dot>On</Badge> : <Badge dot>Off</Badge>}
    >
      <form onSubmit={save} className="space-y-5 p-5">
        <fieldset disabled={!canManage} className="space-y-5">
          {testAllowed && (
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Gateway">
              {(
                [
                  ["razorpay", "Razorpay", "The school's own account", ShieldCheck],
                  ["test", "Test gateway", "Development only: no real money", FlaskConical],
                ] as const
              ).map(([p, label, sub, Icon]) => (
                <button key={p} type="button" role="radio" aria-checked={provider === p} onClick={() => setProvider(p)} className={cn("flex items-start gap-3 rounded-xl border p-3 text-left transition hover:border-primary/50", provider === p && "border-primary bg-primary/5 ring-1 ring-primary")}>
                  <Icon className="mt-0.5 size-4 text-muted-foreground" />
                  <span className="text-sm">
                    <span className="block font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">{sub}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {provider === "razorpay" ? (
            <>
              {!secretsReady && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">This server can&apos;t store gateway keys yet: SECRETS_KEY is not set. Ask VPS support to add it, then come back.</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Key ID" required hint="Razorpay dashboard, Account and settings, API keys.">
                  <Input value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} placeholder="rzp_live_XXXXXXXXXXXX" autoComplete="off" spellCheck={false} />
                </Field>
                <Field label="Key secret" required={!gateway?.hasSecret} hint={gateway?.hasSecret ? "Saved and locked. Type a new one only to replace it." : "Shown once in Razorpay when you make the key."}>
                  <Input type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} placeholder={gateway?.hasSecret ? "••••••••••••" : ""} autoComplete="new-password" />
                </Field>
              </div>
              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <KeyRound className="size-4 text-muted-foreground" /> Webhook (recommended)
                </p>
                <p className="mt-1 text-muted-foreground">So a payment is recorded even if the parent closes the app midway. In Razorpay, add a webhook with this URL, the events payment.captured and order.paid, and a secret of your choosing; put the same secret here.</p>
                <div className="mt-3 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg border bg-card px-3 py-2 text-xs">{webhookUrl}</code>
                  <Button type="button" variant="outline" size="icon" aria-label="Copy the webhook URL" onClick={() => navigator.clipboard?.writeText(webhookUrl).then(() => toast.success("Copied"))}>
                    <Copy />
                  </Button>
                </div>
                <Field label="Webhook secret" className="mt-3" hint={gateway?.hasWebhookSecret ? "Saved. Type a new one only to replace it." : undefined}>
                  <Input type="password" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} placeholder={gateway?.hasWebhookSecret ? "••••••••••••" : ""} autoComplete="new-password" />
                </Field>
              </div>
            </>
          ) : (
            <p className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">Parents see a practice checkout where they can choose whether the payment goes through. Receipts are real records, so use this only on a development server.</p>
          )}
          <label className="flex items-center justify-between gap-3 rounded-xl border p-3">
            <span className="text-sm">
              <span className="block font-medium">Let parents pay online</span>
              <span className="text-xs text-muted-foreground">Switch off to pause it; the office can still collect at the counter.</span>
            </span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </label>
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {gateway ? (
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5" /> Last changed {fmtDateTime(gateway.updatedAt, timeZone)}
                {gateway.updatedByName ? ` by ${gateway.updatedByName}` : ""}
              </span>
            ) : (
              "Not set up yet."
            )}
          </p>
          {canManage && (
            <Button type="submit" loading={pending} disabled={provider === "razorpay" && !secretsReady} data-testid="save-gateway">
              <Save /> Save
            </Button>
          )}
        </div>
      </form>
    </Section>
  );
}
