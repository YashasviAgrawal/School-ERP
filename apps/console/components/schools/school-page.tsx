"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CircleDashed,
  ExternalLink,
  FileArchive,
  GraduationCap,
  History,
  Layers,
  LifeBuoy,
  Globe,
  Mail,
  MapPin,
  Palette,
  Phone,
  ShieldCheck,
  UsersRound,
  Activity,
} from "lucide-react";
import {
  MODULES,
  SCHOOL_STATUS_LABEL,
  STATUS_MOVES,
  customModules,
  type ModuleKey,
  type PlanChange,
  type PlanView,
  type PlatformSchoolDetail,
  type SchoolStatus,
} from "@erp/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Progress,
  Skeleton,
  StatCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  brandStyle,
  cn,
  toast,
} from "@erp/ui";
import { SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note, StatusBadge, number } from "../bits";
import { ErrorState } from "../page-state";
import { useVisitReason } from "../reason";
import { SchoolAdmins } from "./school-admins";
import { SchoolBrand } from "./school-brand";
import { FeaturePicker } from "./feature-picker";
import { SchoolExports } from "./school-exports";
import { SignOutCard } from "./school-sign-out";
import { SchoolSupport } from "./school-support";
import { SchoolVisits } from "./school-visits";

const TABS = ["overview", "brand", "admins", "support", "visits", "export"] as const;
type Tab = (typeof TABS)[number];

export function SchoolPage({ id }: { id: string }) {
  const { data: school, error, reload, setData } = useApi<PlatformSchoolDetail>(`/platform/schools/${id}`);
  const { is } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get("tab");
  const tab: Tab = TABS.includes(asked as Tab) ? (asked as Tab) : "overview";
  const visit = useVisitReason(id);

  if (error && !school) return <ErrorState error={error} onRetry={reload} />;
  if (!school) return <PageSkeleton />;

  const go = (t: string) => router.replace(t === "overview" ? `/schools/${id}` : `/schools/${id}?tab=${t}`, { scroll: false });

  return (
    <div className="space-y-6">
      <Link href="/schools" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Schools
      </Link>

      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          {/* the school's colour on its own mark only: the console's buttons keep the console's colour */}
          <div style={brandStyle(school.brand.color)}>
            <SchoolMark name={school.name} logoUrl={school.brand.logoUrl} className="size-14 rounded-2xl text-lg" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-tight">{school.name}</h1>
              <StatusBadge status={school.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="font-mono">{school.code}</span>
              <span>·</span>
              <a href={school.adminUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                {school.adminUrl.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" />
              </a>
              {school.customDomain && (
                <>
                  <span>·</span>
                  <span>{school.customDomain}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <Tabs value={tab} onValueChange={go}>
        <TabsList className="h-auto w-full flex-wrap justify-start sm:w-auto">
          <TabsTrigger value="overview">
            <ShieldCheck /> Overview
          </TabsTrigger>
          <TabsTrigger value="brand">
            <Palette /> Details & brand
          </TabsTrigger>
          <TabsTrigger value="admins">
            <UsersRound /> Admins
          </TabsTrigger>
          <TabsTrigger value="support">
            <LifeBuoy /> Support view
          </TabsTrigger>
          <TabsTrigger value="visits">
            <History /> Visits
          </TabsTrigger>
          {is("super_admin") && (
            <TabsTrigger value="export">
              <FileArchive /> Export
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="overview" className="mt-6">
          <OverviewTab school={school} onChanged={(s) => setData(s)} />
        </TabsContent>
        <TabsContent value="brand" className="mt-6">
          <SchoolBrand school={school} onChanged={(s) => setData(s)} />
        </TabsContent>
        <TabsContent value="admins" className="mt-6">
          <SchoolAdmins school={school} visit={visit} />
        </TabsContent>
        <TabsContent value="support" className="mt-6">
          <SchoolSupport school={school} visit={visit} />
        </TabsContent>
        <TabsContent value="visits" className="mt-6">
          <SchoolVisits school={school} />
        </TabsContent>
        {is("super_admin") && (
          <TabsContent value="export" className="mt-6">
            <SchoolExports school={school} visit={visit} />
          </TabsContent>
        )}
      </Tabs>
      {visit.dialog}
    </div>
  );
}

function OverviewTab({ school, onChanged }: { school: PlatformSchoolDetail; onChanged: (s: PlatformSchoolDetail) => void }) {
  const steps = school.checklist.filter((c) => !c.upcoming);
  const done = steps.filter((c) => c.done).length;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Students"
            value={number(school.counts.students)}
            icon={GraduationCap}
            tone="info"
            hint={school.limits.students ? `Plan allows ${number(school.limits.students)}` : undefined}
          />
          <StatCard label="Staff" value={number(school.counts.staff)} icon={UsersRound} tone="success" hint={`${number(school.counts.parents)} parents`} />
          <StatCard label="Active, 7 days" value={number(school.counts.activeLast7Days)} icon={Activity} tone="warning" hint="Admin panel or app" />
        </div>
        <Card>
          <CardHeader className="block">
            <div className="flex items-center justify-between gap-4">
              <div>
                <CardTitle>Getting the school ready</CardTitle>
                <CardDescription className="mt-1">
                  {done === steps.length ? "Everything for today is done." : `${done} of ${steps.length} done. Later modules add their own steps.`}
                </CardDescription>
              </div>
              <span className="text-2xl font-semibold tabular-nums">{Math.round((done / Math.max(1, steps.length)) * 100)}%</span>
            </div>
            <Progress value={(done / Math.max(1, steps.length)) * 100} className="mt-3" />
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="divide-y">
              {school.checklist.map((c) => (
                <li key={c.key} className="flex items-start gap-3 py-3">
                  <span
                    className={cn(
                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                      c.done ? "bg-success text-white" : c.upcoming ? "text-muted-foreground/60" : "border-2 border-muted-foreground/30",
                    )}
                  >
                    {c.done ? <Check className="size-3" /> : c.upcoming ? <CircleDashed className="size-5" /> : null}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={cn("text-sm font-medium", c.upcoming && "text-muted-foreground")}>{c.label}</div>
                    <div className="text-xs text-muted-foreground">{c.detail}</div>
                  </div>
                  {c.upcoming && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{c.upcoming}</span>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <div className="space-y-6">
        <ContactCard school={school} />
        <StatusCard school={school} onChanged={onChanged} />
        <PlanCard school={school} onChanged={onChanged} />
        <SignOutCard school={school} onChanged={onChanged} />
      </div>
    </div>
  );
}

/** How to reach the school's office: what the school keeps in Settings > School profile. */
function ContactCard({ school }: { school: PlatformSchoolDetail }) {
  const c = school.contact;
  const a = school.address;
  const place = [a?.line1, a?.city, [a?.state, a?.pincode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const site = c?.website ? (/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`) : null;
  const rows = [
    c?.phone && { icon: Phone, label: "Office phone", value: c.phone, href: `tel:${c.phone.replace(/[^\d+]/g, "")}` },
    c?.email && { icon: Mail, label: "Email", value: c.email, href: `mailto:${c.email}` },
    site && { icon: Globe, label: "Website", value: c!.website!.replace(/^https?:\/\//i, ""), href: site, external: true },
    place && { icon: MapPin, label: "Address", value: place },
  ].filter(Boolean) as { icon: typeof Phone; label: string; value: string; href?: string; external?: boolean }[];
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Reaching the school</CardTitle>
        <CardDescription className="mt-1">What the school keeps in Settings &gt; School profile.</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {rows.length ? (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.label} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <r.icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{r.label}</div>
                  {r.href ? (
                    <a
                      href={r.href}
                      {...(r.external ? { target: "_blank", rel: "noreferrer" } : {})}
                      className="break-words text-sm font-medium hover:underline"
                    >
                      {r.value}
                    </a>
                  ) : (
                    <div className="break-words text-sm font-medium">{r.value}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No phone, email or address yet. The school adds them in Settings &gt; School profile.</p>
        )}
        {rows.length > 0 && !c && (
          <p className="mt-3 text-xs text-muted-foreground">No office phone, email or website yet: the school adds them in its profile.</p>
        )}
      </CardContent>
    </Card>
  );
}

const MOVE_TEXT: Record<SchoolStatus, { verb: string; text: string; tone: "default" | "outline" | "destructive" }> = {
  active: { verb: "Take live", text: "Everyone at the school can sign in and use it.", tone: "default" },
  trial: { verb: "Back to trial", text: "", tone: "outline" },
  suspended: { verb: "Suspend", text: "Nobody at the school can sign in until it is restored. Their data is kept.", tone: "outline" },
  archived: {
    verb: "Archive",
    text: "The school is closed: nobody signs in and it leaves the lists. Its data is kept until it is deleted.",
    tone: "destructive",
  },
};

function StatusCard({ school, onChanged }: { school: PlatformSchoolDetail; onChanged: (s: PlatformSchoolDetail) => void }) {
  const { is } = useSession();
  const [to, setTo] = React.useState<SchoolStatus | null>(null);
  const moves = STATUS_MOVES[school.status].filter((m) => is("super_admin") || (is("onboarding") && school.status === "trial" && m === "active"));
  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Status</CardTitle>
        <CardDescription className="mt-1">
          {school.status === "trial" && "In trial: being set up and tried out."}
          {school.status === "active" && "Live: the school is using it."}
          {school.status === "suspended" && "Suspended: nobody at the school can sign in."}
          {school.status === "archived" && "Archived: closed and hidden from lists."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <div className="flex flex-wrap gap-2">
          {moves.map((m) => (
            <Button key={m} variant={MOVE_TEXT[m].tone} size="sm" onClick={() => setTo(m)}>
              {MOVE_TEXT[m].verb}
            </Button>
          ))}
        </div>
        {moves.length === 0 && <p className="text-sm text-muted-foreground">Your console role can&apos;t change this school&apos;s status.</p>}
        <p className="text-xs text-muted-foreground">Set up {formatDate(school.createdAt)}</p>
      </CardContent>
      <StatusDialog school={school} to={to} onClose={() => setTo(null)} onChanged={onChanged} />
    </Card>
  );
}

function StatusDialog({
  school,
  to,
  onClose,
  onChanged,
}: {
  school: PlatformSchoolDetail;
  to: SchoolStatus | null;
  onClose: () => void;
  onChanged: (s: PlatformSchoolDetail) => void;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [last, setLast] = React.useState(to);
  if (to !== last) {
    setLast(to);
    setReason("");
    setError(null);
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!to) return;
    if (reason.trim().length < 5) return setError("Say why, in a few words. The school's admins can see it.");
    setBusy(true);
    try {
      const s = await api.put<PlatformSchoolDetail>(`/platform/schools/${school.id}/status`, { status: to, reason });
      onChanged(s);
      toast.success(`${school.name}: ${SCHOOL_STATUS_LABEL[to]}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(to)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {to && (
          <form onSubmit={save} className="space-y-5">
            <DialogHeader>
              <DialogTitle>
                {MOVE_TEXT[to].verb} {school.name}?
              </DialogTitle>
              {MOVE_TEXT[to].text && <DialogDescription>{MOVE_TEXT[to].text}</DialogDescription>}
            </DialogHeader>
            <Field label="Reason" hint="Kept in the school's visits log and audit log." error={error}>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                maxLength={300}
                placeholder={to === "active" ? "Set-up finished, the school is ready" : "Fees unpaid for three months"}
                autoFocus
              />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant={to === "archived" ? "destructive" : "default"} loading={busy}>
                {MOVE_TEXT[to].verb}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PlanCard({ school, onChanged }: { school: PlatformSchoolDetail; onChanged: (s: PlatformSchoolDetail) => void }) {
  const { is } = useSession();
  const [open, setOpen] = React.useState(false);
  // a new key each time the dialog opens, so it starts from the school as it is now
  const [round, setRound] = React.useState(0);
  const [result, setResult] = React.useState<PlanChange | null>(null);
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Layers className="size-4 text-primary-ink" /> {school.plan?.name ?? "No plan"}
            {school.customModules && <Badge tone="info">Features chosen by hand</Badge>}
          </CardTitle>
          <CardDescription className="mt-1">
            {school.limits.students ? `Up to ${number(school.limits.students)} students` : "No student limit"}
            {school.limits.smsPerMonth !== undefined && ` · ${number(school.limits.smsPerMonth)} SMS a month`}
          </CardDescription>
        </div>
        {is("super_admin", "onboarding") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setRound((r) => r + 1);
              setOpen(true);
            }}
          >
            Change plan or features
          </Button>
        )}
      </CardHeader>
      <CardContent className="pt-0">
        <ul className="grid gap-1.5 text-sm">
          {school.modules.map((m) => (
            <li key={m} className="flex items-center gap-2">
              <Check className="size-3.5 text-success" /> {MODULES[m as ModuleKey] ?? m}
            </li>
          ))}
        </ul>
        {result && <PlanResult result={result} />}
      </CardContent>
      <PlanDialog
        key={round}
        open={open}
        school={school}
        onClose={() => setOpen(false)}
        onChanged={(r) => {
          setResult(r);
          onChanged(r.school);
        }}
      />
    </Card>
  );
}

function PlanResult({ result }: { result: PlanChange }) {
  const off = result.switchedOff.filter((r) => r.permissions.length);
  const on = result.switchedOn.filter((r) => r.permissions.length);
  if (!off.length && !on.length) return <Note className="mt-4">No role lost or gained anything with this change.</Note>;
  return (
    <div className="mt-4 space-y-3">
      {off.length > 0 && (
        <Note tone="warning" title="Switched off for now">
          {off.map((r) => `${r.role} (${r.permissions.length})`).join(", ")}. They come back if the school gets those features again.
        </Note>
      )}
      {on.length > 0 && (
        <Note tone="success" title="Switched back on">
          {on.map((r) => `${r.role} (${r.permissions.length})`).join(", ")}.
        </Note>
      )}
    </div>
  );
}

function PlanDialog({
  open,
  school,
  onClose,
  onChanged,
}: {
  open: boolean;
  school: PlatformSchoolDetail;
  onClose: () => void;
  onChanged: (r: PlanChange) => void;
}) {
  const plans = useApi<PlanView[]>(open ? "/platform/plans" : null);
  const [pick, setPick] = React.useState<string | null>(null);
  const [customize, setCustomize] = React.useState(school.customModules);
  const [modules, setModules] = React.useState<string[]>(school.modules);
  const [busy, setBusy] = React.useState(false);
  const current = school.plan?.id ?? null;
  const chosen = plans.data?.find((p) => p.id === (pick ?? current));
  const planChanged = Boolean(pick && pick !== current);
  const after = chosen ? (customize ? modules : chosen.modules) : school.modules;
  const losing = school.modules.filter((m) => !after.includes(m));
  const gaining = after.filter((m) => !school.modules.includes(m));
  // what the server would keep as hand-picked, against what it keeps now
  const customNow = school.customModules ? school.modules : [];
  const customNext = chosen ? customModules(customize ? modules : null, chosen.modules) : customNow;
  const changed = planChanged || customNext.join(",") !== customNow.join(",");
  const empty = customize && modules.length === 0;

  const pickPlan = (p: PlanView) => {
    setPick(p.id);
    // a new plan starts the hand-picked features from its own
    setModules(p.id === current && school.customModules ? school.modules : p.modules);
  };

  const save = async () => {
    if (!chosen || !changed) return onClose();
    if (empty) return;
    setBusy(true);
    try {
      const r = await api.put<PlanChange>(`/platform/schools/${school.id}/plan`, { planId: chosen.id, modules: customize ? modules : null });
      onChanged(r);
      toast.success(planChanged ? `Now on ${r.school.plan?.name}` : "Features saved");
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Change {school.name}&apos;s plan or features</DialogTitle>
          <DialogDescription>
            Fewer features switch off what is left out at once. Nothing is deleted: giving a feature back switches it on again.
          </DialogDescription>
        </DialogHeader>
        {!plans.data ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-2" role="radiogroup">
            {plans.data
              .filter((p) => p.active || p.id === current)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={(pick ?? current) === p.id}
                  onClick={() => pickPlan(p)}
                  className={cn(
                    "flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition hover:border-primary-ink/40",
                    (pick ?? current) === p.id && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
                  )}
                >
                  <div>
                    <div className="text-sm font-medium">
                      {p.name} {p.id === current && <span className="ml-1 text-xs font-normal text-muted-foreground">(now)</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{p.modules.length} modules</div>
                  </div>
                  {(pick ?? current) === p.id && <Check className="size-4 text-primary-ink" />}
                </button>
              ))}
          </div>
        )}
        {chosen && (
          <FeaturePicker
            planName={chosen.name}
            planModules={chosen.modules}
            customize={customize}
            modules={modules}
            error={empty ? "Pick at least one feature, or switch off choosing by hand." : undefined}
            onCustomize={(on) => {
              setCustomize(on);
              // switching on starts from what the school has now (on this plan), or the new plan's
              if (on) setModules(planChanged ? chosen.modules : school.modules);
            }}
            onToggle={(m, on) => setModules((prev) => (on ? [...prev, m] : prev.filter((x) => x !== m)))}
            onReset={() => setModules(chosen.modules)}
          />
        )}
        {changed && (losing.length > 0 || gaining.length > 0) && (
          <div className="space-y-2 text-sm">
            {losing.length > 0 && (
              <Note tone="warning" title="Switched off">
                {losing.map((m) => MODULES[m as ModuleKey] ?? m).join(", ")}
              </Note>
            )}
            {gaining.length > 0 && (
              <Note tone="success" title="Added">
                {gaining.map((m) => MODULES[m as ModuleKey] ?? m).join(", ")}
              </Note>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!changed || empty}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-20" />
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-2xl" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <Skeleton className="h-10 w-full max-w-xl" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Skeleton className="h-96 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    </div>
  );
}
