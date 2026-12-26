"use client";
import * as React from "react";
import Link from "next/link";
import {
  BadgePercent,
  BellRing,
  Bus,
  ChevronDown,
  ChevronLeft,
  HandCoins,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Undo2,
  Users,
  Wallet,
} from "lucide-react";
import {
  FollowUpBody,
  PAYMENT_MODE_LABEL,
  WaiveFineBody,
  rupees,
  type DueInstalment,
  type FollowUpView,
  type RemindResult,
  type StudentFees,
} from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  PageHeader,
  Progress,
  Skeleton,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, timeAgo } from "@/lib/format";
import { type FieldErrors, apiFieldErrors, check } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, RequirePermission } from "../page-state";
import { addDays, shortDay } from "../attendance/shared";
import { CollectDialog } from "./collect-dialog";
import { MoneyAheadCard } from "./credit-card";
import { ReceiptDialog } from "./receipt";
import { DueBadge, Money, RupeeInput, parseRupees } from "./shared";

export function StudentFeesPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={["fees.view", "recovery.view"]}>
      <StudentFeesView id={id} />
    </RequirePermission>
  );
}

function StudentFeesView({ id }: { id: string }) {
  const { can } = useSession();
  const { data, error, reload, setData } = useApi<StudentFees>(`/fees/students/${id}`);
  const [collecting, setCollecting] = React.useState(false);
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<"concessions" | "heads" | "followup" | "remind" | null>(null);
  const [waiving, setWaiving] = React.useState<DueInstalment | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <div className="space-y-4">
        <Skeleton className="h-14 w-80" />
        <div className="grid gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    );

  const { student: st, dues, can: may } = data;
  const t = dues.totals;
  const back = can("fees.view") || can("fees.collect") ? { href: "/fees", label: "Fees" } : { href: "/fee-recovery/dues", label: "Dues & defaulters" };
  const paidPct = t.payable ? Math.min(100, Math.round((t.paid / t.payable) * 100)) : 0;
  // the next instalment still to fall due (an overdue one is in the Overdue tile)
  const coming = dues.instalments.find((i) => i.status === "due");

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow={
          <Link href={back.href} className="inline-flex items-center gap-1 hover:underline">
            <ChevronLeft className="size-3.5" /> {back.label}
          </Link>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {st.name}
            {st.status !== "active" && <Badge tone="neutral">{st.status === "left" ? "Left the school" : st.status}</Badge>}
          </span>
        }
        description={[st.admissionNo, st.section, st.rollNo != null ? `Roll ${st.rollNo}` : null, data.session.name].filter(Boolean).join(" · ")}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link href={`/students/${st.id}`}>Profile</Link>
            </Button>
            {may.remind && t.due > 0 && (
              <Button variant="outline" onClick={() => setDialog("remind")}>
                <BellRing /> Remind
              </Button>
            )}
            {may.collect && t.due > 0 && dues.plan === "published" && (
              <Button onClick={() => setCollecting(true)}>
                <Wallet /> Collect fee
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-6">
        {dues.plan === "none" && (
          <Note tone="warning" title={`No fee plan for ${st.section ?? "this class"} yet`}>
            {may.manage && st.classId ? (
              <>
                Set it on{" "}
                <Link href={`/fees/plans/${st.classId}`} className="font-medium underline underline-offset-2">
                  the class&apos;s fee plan
                </Link>
                .
              </>
            ) : (
              "The fee office sets each class's plan for the year."
            )}
          </Note>
        )}
        {dues.plan === "draft" && (
          <Note tone="warning" title="The class's fee plan is still a draft">
            The amounts below are what it would ask. The family and the counter see them once it is published.
          </Note>
        )}
        {data.arrears.length > 0 && (
          <Note tone="danger" title="Owes from earlier years">
            {data.arrears.map((a) => `${rupees(a.due)} for ${a.session}`).join(", ")}
          </Note>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="p-4">
            <p className="text-[13px] font-medium text-muted-foreground">Year&apos;s fees</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{rupees(t.payable)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t.concession > 0 ? `After ${rupees(t.concession)} of concessions` : "No concession"}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[13px] font-medium text-muted-foreground">Paid</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-success">{rupees(t.paid)}</p>
            <Progress value={paidPct} className="mt-2.5 h-1.5" />
          </Card>
          <Card className={cn("p-4", t.overdue > 0 && "border-danger/30 bg-danger-soft/30")}>
            <p className="text-[13px] font-medium text-muted-foreground">Overdue</p>
            <p className={cn("mt-1 text-2xl font-semibold tabular-nums", t.overdue > 0 && "text-danger")}>{rupees(t.overdue)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t.fineOwed > 0 ? `With ${rupees(t.fineOwed)} of late fine` : "No late fine"}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[13px] font-medium text-muted-foreground">Still to pay</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{rupees(t.due)}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {coming
                ? `Next: ${coming.name}, ${rupees(coming.balance + coming.fine.owed)} by ${shortDay(coming.dueOn)}`
                : t.due > 0
                  ? "Nothing more falls due this year"
                  : t.payable
                    ? "All paid for the year"
                    : "–"}
            </p>
          </Card>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between border-b px-5 py-3.5">
                <h2 className="font-semibold">Instalments</h2>
                {dues.newAdmission && <Badge tone="info">New admission</Badge>}
              </div>
              {dues.instalments.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">No instalments yet.</p>
              ) : (
                <div className="divide-y">
                  {dues.instalments.map((d) => (
                    <InstalmentRow
                      key={d.id}
                      d={d}
                      open={open === d.id}
                      onToggle={() => setOpen((o) => (o === d.id ? null : d.id))}
                      onWaive={may.waive && d.fine.owed > 0 ? () => setWaiving(d) : undefined}
                      from={dues.credit.from}
                    />
                  ))}
                </div>
              )}
            </Card>

            <MoneyAheadCard fees={data} onSaved={setData} />

            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between border-b px-5 py-3.5">
                <h2 className="font-semibold">Receipts</h2>
                <span className="text-xs text-muted-foreground">{pluralize(data.receipts.length, "receipt")}</span>
              </div>
              {data.receipts.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">No receipts this year.</p>
              ) : (
                <ul className="divide-y">
                  {data.receipts.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => setReceipt(r.id)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-muted/40"
                      >
                        <span
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-xl",
                            r.status === "cancelled" ? "bg-muted text-muted-foreground" : "bg-success-soft text-success",
                          )}
                        >
                          <ReceiptText className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-mono text-sm font-medium">{r.number}</span>
                          <span className="block text-xs text-muted-foreground">
                            {formatDate(`${r.paidOn}T12:00:00+05:30`)} · {PAYMENT_MODE_LABEL[r.mode]} · {r.collectedByName}
                          </span>
                        </span>
                        {r.status === "cancelled" && <Badge tone="danger">Cancelled</Badge>}
                        <span className={cn("text-sm font-semibold tabular-nums", r.status === "cancelled" && "text-muted-foreground line-through")}>
                          {rupees(r.amount)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between border-b px-5 py-3.5">
                <h2 className="font-semibold">Follow-ups and reminders</h2>
                {may.remind && (
                  <Button size="sm" variant="outline" onClick={() => setDialog("followup")}>
                    <Plus /> Note a call
                  </Button>
                )}
              </div>
              <Timeline fees={data} />
            </Card>
          </div>

          <div className="space-y-6">
            <SideCard icon={Users} title="Family">
              {data.guardians.length === 0 ? (
                <p className="text-sm text-muted-foreground">No parent or guardian on record.</p>
              ) : (
                <ul className="space-y-3">
                  {data.guardians.map((g, i) => (
                    <li key={i} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{g.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          <span className="capitalize">{g.relation}</span>
                          {g.primary && " · first contact"}
                        </span>
                      </span>
                      {g.phone && (
                        <a
                          href={`tel:${g.phone}`}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
                        >
                          <Phone className="size-3.5" /> {g.phone}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </SideCard>

            <SideCard
              icon={BadgePercent}
              title="Concessions"
              action={
                may.waive &&
                data.options.concessions.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setDialog("concessions")}>
                    <Pencil /> Change
                  </Button>
                )
              }
            >
              {data.concessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">None this year.</p>
              ) : (
                <ul className="space-y-2.5">
                  {data.concessions.map((c) => (
                    <li key={c.id} className="text-sm">
                      <span className="font-medium">{c.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.text}
                        {c.grantedByName ? ` · given by ${c.grantedByName}` : ""}
                      </span>
                      {c.note && <span className="mt-0.5 block text-xs italic text-muted-foreground">{c.note}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </SideCard>

            {(data.heads.length > 0 || data.options.heads.length > 0) && (
              <SideCard
                icon={Bus}
                title="Added fees"
                action={
                  may.manage &&
                  data.options.heads.length > 0 && (
                    <Button size="sm" variant="ghost" onClick={() => setDialog("heads")}>
                      <Pencil /> Change
                    </Button>
                  )
                }
              >
                {data.heads.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None. Transport and similar fees are added here for the students who take them.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {data.heads.map((h) => (
                      <li key={h.headId} className="flex justify-between gap-3 text-sm">
                        <span>
                          <span className="font-medium">{h.name}</span>
                          {h.note && <span className="block text-xs text-muted-foreground">{h.note}</span>}
                        </span>
                        <span className="text-xs text-muted-foreground">{h.amount != null ? `${rupees(h.amount)} each instalment` : "Plan's amount"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </SideCard>
            )}

            {data.waivers.length > 0 && (
              <SideCard icon={Undo2} title="Late fines let go">
                <ul className="space-y-2.5">
                  {data.waivers.map((w) => (
                    <li key={w.id} className="text-sm">
                      <span className="flex justify-between gap-3">
                        <span className="font-medium">{w.instalment}</span>
                        <span className="tabular-nums">{rupees(w.amount)}</span>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {w.reason} · {w.byName}, {ago(w.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </SideCard>
            )}
          </div>
        </div>
      </div>

      {may.collect && (
        <CollectDialog
          fees={data}
          open={collecting}
          onOpenChange={setCollecting}
          onCollected={() => {
            reload();
          }}
        />
      )}
      <ReceiptDialog id={receipt} onOpenChange={(v) => !v && setReceipt(null)} onChanged={reload} />
      <ConcessionsDialog open={dialog === "concessions"} onOpenChange={(v) => setDialog(v ? "concessions" : null)} fees={data} onSaved={setData} />
      <HeadsDialog open={dialog === "heads"} onOpenChange={(v) => setDialog(v ? "heads" : null)} fees={data} onSaved={setData} />
      <FollowUpDialog
        open={dialog === "followup"}
        onOpenChange={(v) => setDialog(v ? "followup" : null)}
        student={st}
        today={data.today}
        onSaved={(f) => setData((d) => d && { ...d, followUps: [f, ...d.followUps] })}
      />
      <WaiveDialog instalment={waiving} onOpenChange={(v) => !v && setWaiving(null)} fees={data} onSaved={setData} />
      <ConfirmDialog
        open={dialog === "remind"}
        onOpenChange={(v) => setDialog(v ? "remind" : null)}
        tone="default"
        title={`Remind ${st.name}'s family?`}
        description={`They get a reminder for ${rupees(t.overdue > 0 ? t.overdue : (dues.next?.amount ?? t.due))} in the app, and by SMS or WhatsApp as the school's notification settings say.`}
        confirmLabel="Send reminder"
        onConfirm={async () => {
          const r = await api.post<RemindResult>("/fees/reminders", { studentIds: [st.id] });
          if (r.sent > 0) toast.success(`Reminder sent to ${pluralize(r.families, "parent")}`);
          else toast.error(r.skipped[0]?.reason ?? "No reminder was sent.");
          reload();
        }}
      />
    </div>
  );
}

function InstalmentRow({
  d,
  open,
  onToggle,
  onWaive,
  from,
}: {
  d: DueInstalment;
  open: boolean;
  onToggle: () => void;
  onWaive?: () => void;
  /** the years money was brought forward from */
  from: string[];
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-muted/30"
      >
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", open && "rotate-180")} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {d.name} <DueBadge status={d.status} paid={d.paid} />
          </span>
          <span className="block text-xs text-muted-foreground">
            {d.status === "paid" && d.clearedOn
              ? `Paid off ${shortDay(d.clearedOn)}`
              : d.status === "overdue"
                ? `Was due ${shortDay(d.dueOn)}, ${pluralize(d.daysOverdue, "day")} ago`
                : `Due ${shortDay(d.dueOn)}`}
          </span>
        </span>
        <span className="hidden text-right text-xs text-muted-foreground sm:block">
          <span className="block">Paid</span>
          <span className="tabular-nums text-foreground">{rupees(d.paid + d.credit)}</span>
        </span>
        <span className="w-24 text-right">
          <span className="block text-xs text-muted-foreground">{d.status === "paid" ? "Fee" : "To pay"}</span>
          <span className={cn("font-semibold tabular-nums", d.status === "overdue" && "text-danger")}>
            {rupees(d.status === "paid" ? d.payable : d.balance + d.fine.owed)}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 bg-muted/20 px-5 pb-4 pt-1 sm:pl-12">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1.5 text-left font-medium">Fee</th>
                <th className="py-1.5 text-right font-medium">Amount</th>
                <th className="py-1.5 text-right font-medium">Concession</th>
                <th className="py-1.5 text-right font-medium">Paid</th>
                <th className="py-1.5 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.headId} className="border-t border-border/60">
                  <td className="py-1.5">{l.head}</td>
                  <td className="py-1.5 text-right">
                    <Money value={l.amount} />
                  </td>
                  <td className="py-1.5 text-right text-success">{l.concession ? `-${rupees(l.concession)}` : "–"}</td>
                  <td className="py-1.5 text-right">
                    <Money value={l.paid} dash />
                  </td>
                  <td className="py-1.5 text-right font-medium">
                    <Money value={l.balance} dash />
                  </td>
                </tr>
              ))}
              {(d.fine.amount > 0 || d.fine.waived > 0) && (
                <tr className="border-t border-border/60">
                  <td className="py-1.5">
                    Late fine{" "}
                    <span className="text-xs text-muted-foreground">
                      ({pluralize(d.fine.days, "day")}
                      {d.fine.waived ? `, ${rupees(d.fine.waived)} let go` : ""})
                    </span>
                  </td>
                  <td className="py-1.5 text-right">
                    <Money value={d.fine.amount} />
                  </td>
                  <td className="py-1.5 text-right">–</td>
                  <td className="py-1.5 text-right">
                    <Money value={d.fine.paid} dash />
                  </td>
                  <td className="py-1.5 text-right font-medium text-danger">
                    <Money value={d.fine.owed} dash />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {d.credit > 0 && (
            <p className="text-xs text-muted-foreground">
              {rupees(d.credit)} of it paid with money paid ahead{from.length ? ` (brought forward from ${from.join(", ")})` : " on another instalment"}.
            </p>
          )}
          {d.advance > 0 && (
            <p className="text-xs text-muted-foreground">
              {rupees(d.advance)} paid beyond what it asks now (a concession given later, or a class change). It pays the other instalments first; what is left
              shows under Money paid ahead.
            </p>
          )}
          {onWaive && (
            <Button size="sm" variant="outline" onClick={onWaive}>
              <Undo2 /> Let the late fine go
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SideCard({ icon: Icon, title, action, children }: { icon: typeof Users; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon className="size-4 text-muted-foreground" /> {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** Calls noted by the office and reminders sent, newest first. */
/** "yesterday", "3 days ago" or the date, to follow a name. */
function ago(iso: string) {
  const s = timeAgo(iso);
  return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

function Timeline({ fees }: { fees: StudentFees }) {
  const items = [
    ...fees.followUps.map((f) => ({ at: f.createdAt, kind: "note" as const, f })),
    ...fees.reminders.map((r) => ({ at: r.createdAt, kind: "reminder" as const, r })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (!items.length) return <p className="px-5 py-8 text-center text-sm text-muted-foreground">No reminders or calls yet.</p>;
  return (
    <ol className="space-y-0 px-5 py-3">
      {items.slice(0, 20).map((it, i) => (
        <li key={i} className="relative flex gap-3 pb-4 last:pb-1">
          <span
            className={cn(
              "z-10 flex size-7 shrink-0 items-center justify-center rounded-full",
              it.kind === "note" ? "bg-primary-soft text-primary-soft-foreground" : "bg-warning-soft text-warning",
            )}
          >
            {it.kind === "note" ? <MessageSquareText className="size-3.5" /> : <BellRing className="size-3.5" />}
          </span>
          {i < Math.min(items.length, 20) - 1 && <span className="absolute left-3.5 top-7 h-[calc(100%-1.75rem)] w-px bg-border" />}
          <div className="min-w-0 pt-0.5 text-sm">
            {it.kind === "note" ? (
              <>
                <p>{it.f.note}</p>
                <p className="text-xs text-muted-foreground">
                  {it.f.byName}, {ago(it.f.createdAt)}
                  {it.f.promisedOn && (
                    <span className={cn("ml-1 font-medium", it.f.promisedOn < fees.today ? "text-danger" : "text-primary-ink")}>
                      · promised to pay by {shortDay(it.f.promisedOn)}
                    </span>
                  )}
                </p>
              </>
            ) : (
              <>
                <p>
                  {it.r.kind === "before" ? "Reminder before the due date" : it.r.kind === "manual" ? "Reminder sent by hand" : "Overdue reminder"} for{" "}
                  {rupees(it.r.amount)}
                </p>
                <p className="text-xs text-muted-foreground">
                  To {pluralize(it.r.sentTo, "parent")}
                  {it.r.byName ? ` by ${it.r.byName}` : ", sent automatically"}, {ago(it.r.createdAt)}
                </p>
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function ConcessionsDialog({
  open,
  onOpenChange,
  fees,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  fees: StudentFees;
  onSaved: (f: StudentFees) => void;
}) {
  const [ids, setIds] = React.useState<string[]>([]);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setIds(fees.concessions.map((c) => c.id));
      setNote("");
      setError(null);
    }
  }
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api.put<StudentFees>(`/fees/students/${fees.student.id}/concessions`, { concessionIds: ids, note: note.trim() || null }));
      toast.success("Concessions saved");
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Concessions for {fees.student.name}</DialogTitle>
          <DialogDescription>For {fees.session.name}. What they owe is worked out again at once, and the change is in the audit log.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          {fees.options.concessions.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-muted/50">
              <Checkbox checked={ids.includes(c.id)} onCheckedChange={(v) => setIds((p) => (v ? [...p, c.id] : p.filter((x) => x !== c.id)))} />
              <span className="text-sm">
                <span className="font-medium">{c.name}</span>
                <span className="block text-xs text-muted-foreground">{c.text}</span>
              </span>
            </label>
          ))}
        </div>
        <Field label="Why" hint="Optional: the sibling's name, the letter it was given on.">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HeadsDialog({
  open,
  onOpenChange,
  fees,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  fees: StudentFees;
  onSaved: (f: StudentFees) => void;
}) {
  type Pick = { on: boolean; amount: string; note: string };
  const [picks, setPicks] = React.useState<Record<string, Pick>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicks(
        Object.fromEntries(
          fees.options.heads.map((h) => {
            const had = fees.heads.find((x) => x.headId === h.id);
            return [h.id, { on: Boolean(had), amount: had?.amount != null ? String(had.amount) : "", note: had?.note ?? "" }];
          }),
        ),
      );
      setError(null);
    }
  }
  const set = (id: string, p: Partial<Pick>) => setPicks((ps) => ({ ...ps, [id]: { ...ps[id]!, ...p } }));
  const save = async () => {
    const heads = Object.entries(picks)
      .filter(([, p]) => p.on)
      .map(([headId, p]) => ({ headId, amount: p.amount ? parseRupees(p.amount) : null, note: p.note.trim() || null }));
    if (heads.some((h) => h.amount !== null && Number.isNaN(h.amount))) return setError("Amounts are in whole rupees.");
    setBusy(true);
    try {
      onSaved(await api.put<StudentFees>(`/fees/students/${fees.student.id}/heads`, { heads }));
      toast.success("Added fees saved");
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Added fees for {fees.student.name}</DialogTitle>
          <DialogDescription>Fees only some students pay, like transport. Leave the amount empty to charge the plan&apos;s amount.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {fees.options.heads.map((h) => {
            const p = picks[h.id];
            if (!p) return null;
            return (
              <div key={h.id} className={cn("rounded-xl border p-3", p.on && "border-primary-ink/40 bg-primary/5")}>
                <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
                  <Checkbox checked={p.on} onCheckedChange={(v) => set(h.id, { on: v === true })} /> {h.name}
                </label>
                {p.on && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
                    <Field label="Own amount" htmlFor={`own-${h.id}`}>
                      <RupeeInput
                        id={`own-${h.id}`}
                        value={p.amount}
                        onChange={(e) => set(h.id, { amount: e.target.value.replace(/[^\d]/g, "") })}
                        placeholder="Plan's"
                      />
                    </Field>
                    <Field label="Note">
                      <Input value={p.note} onChange={(e) => set(h.id, { note: e.target.value })} maxLength={100} placeholder="Route 4, Sector 15 stop" />
                    </Field>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A note of a call with a family, and the day they promised to pay by. The dues list uses it too. */
export function FollowUpDialog({
  open,
  onOpenChange,
  student,
  today,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student: { id: string; name: string };
  today: string;
  onSaved: (f: FollowUpView) => void;
}) {
  const [note, setNote] = React.useState("");
  const [promisedOn, setPromisedOn] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [wasOpen, setWasOpen] = React.useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setNote("");
      setPromisedOn("");
      setErrors({});
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { note, promisedOn: promisedOn || null };
    const c = check(FollowUpBody, body);
    if (!c.ok) return setErrors(c.errors);
    setBusy(true);
    try {
      onSaved(await api.post<FollowUpView>(`/fees/students/${student.id}/follow-ups`, body));
      toast.success("Noted");
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Note a call with {student.name}&apos;s family</DialogTitle>
            <DialogDescription>What was said, and the day they promised to pay by, if they did.</DialogDescription>
          </DialogHeader>
          <Field label="What was said" error={errors.note} required>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              autoFocus
              placeholder="Father will pay Term 2 after salary"
            />
          </Field>
          <Field label="Promised to pay by" error={errors.promisedOn}>
            <Input type="date" value={promisedOn} min={today} max={addDays(today, 180)} onChange={(e) => setPromisedOn(e.target.value)} />
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save note
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WaiveDialog({
  instalment,
  onOpenChange,
  fees,
  onSaved,
}: {
  instalment: DueInstalment | null;
  onOpenChange: (v: boolean) => void;
  fees: StudentFees;
  onSaved: (f: StudentFees) => void;
}) {
  const [amount, setAmount] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [busy, setBusy] = React.useState(false);
  const [was, setWas] = React.useState<DueInstalment | null>(null);
  if (instalment !== was) {
    setWas(instalment);
    if (instalment) {
      setAmount(String(instalment.fine.owed));
      setReason("");
      setErrors({});
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instalment) return;
    const body = { instalmentId: instalment.id, amount: parseRupees(amount) ?? NaN, reason };
    const c = check(WaiveFineBody, body);
    if (!c.ok) return setErrors(c.errors);
    if (body.amount > instalment.fine.owed) return setErrors({ amount: `The fine is ${rupees(instalment.fine.owed)}.` });
    setBusy(true);
    try {
      onSaved(await api.post<StudentFees>(`/fees/students/${fees.student.id}/waive`, body));
      toast.success(`${rupees(body.amount)} of late fine let go`);
      onOpenChange(false);
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? { _: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(instalment)} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Let the late fine go</DialogTitle>
            <DialogDescription>
              {instalment?.name}: {rupees(instalment?.fine.owed ?? 0)} of fine so far. It is in the audit log with your name and the reason.
            </DialogDescription>
          </DialogHeader>
          <Field label="How much" htmlFor="waive-amount" error={errors.amount}>
            <RupeeInput id="waive-amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))} />
          </Field>
          <Field label="Why" error={errors.reason} required>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Medical emergency in the family" />
          </Field>
          {errors._ && <Note tone="danger">{errors._}</Note>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <HandCoins /> Let it go
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
