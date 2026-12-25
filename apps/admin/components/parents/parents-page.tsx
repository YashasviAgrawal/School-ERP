"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, CircleCheck, Clock, Download, History, LogOut, Phone, Search, Smartphone, UserRoundX, Users } from "lucide-react";
import {
  LEAVER_DAYS,
  PARENT_APP_LABEL,
  RELATION_LABEL,
  formatPhone,
  leaverDaysLabel,
  type LeaverDays,
  type LeaverSettings,
  normalizePhone,
  type OtpSent,
  type ParentApp,
  type ParentDetail,
  type ParentListItem,
  type ParentPage,
} from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Skeleton,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Table,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { OtpInput } from "../otp-input";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";

const PAGE = 50;
type Filter = "all" | ParentApp;

const FILTERS: { key: Filter; label: string; icon: typeof Users; tone: string }[] = [
  { key: "all", label: "All parents", icon: Users, tone: "bg-primary/10 text-primary-ink" },
  { key: "using", label: "Use the app", icon: CircleCheck, tone: "bg-success-soft text-success" },
  { key: "never", label: "Not signed in yet", icon: Clock, tone: "bg-warning-soft text-warning" },
  { key: "closed", label: "Access closed", icon: UserRoundX, tone: "bg-muted text-muted-foreground" },
];

export function ParentsPage() {
  return (
    <RequirePermission permission="guardians.view">
      <Parents />
    </RequirePermission>
  );
}

function Parents() {
  const [filter, setFilter] = React.useState<Filter>("all");
  const [typed, setTyped] = React.useState("");
  const [q, setQ] = React.useState("");
  const [limit, setLimit] = React.useState(PAGE);
  const [open, setOpen] = React.useState<string | null>(null);
  // ?open= from the search box opens that parent
  const router = useRouter();
  const pathname = usePathname();
  const asked = useSearchParams().get("open");
  const [dismissed, setDismissed] = React.useState<string | null>(null);
  const shown = open ?? (asked && asked !== dismissed ? asked : null);
  const close = () => {
    setOpen(null);
    if (asked) {
      setDismissed(asked);
      router.replace(pathname, { scroll: false });
    }
  };

  // search after a short pause in typing
  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);
  const key = `${filter}|${q}`;
  const [lastKey, setLastKey] = React.useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setLimit(PAGE);
  }

  const list = useApi<ParentPage>("/parents", { app: filter, q: q || undefined, limit });
  const rows = list.data?.items ?? [];
  const counts = list.data?.counts;
  const openCount = counts ? counts.using + counts.never : 0;
  const share = counts && openCount > 0 ? Math.round((counts.using / openCount) * 100) : null;
  const [exporting, setExporting] = React.useState(false);
  // the list as it stands (the filter and the search), every page
  const exportSheet = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams({ app: filter, ...(q ? { q } : {}) });
      await downloadFile(`/parents/export?${qs}`, "Parents.xlsx");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Students"
        title="Parents"
        description="Everyone who can open a child's records in the app. One mobile number works for all of a parent's children."
        actions={
          <Button variant="outline" onClick={exportSheet} loading={exporting} disabled={!list.data || list.data.total === 0}>
            <Download /> Excel
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="tablist" aria-label="Show">
        {FILTERS.map((f) => {
          const n = counts?.[f.key];
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(f.key)}
              className={cn(
                "group flex flex-col justify-start rounded-xl border bg-card p-4 text-left shadow-soft transition hover:border-primary-ink/40",
                active && "border-primary-ink ring-2 ring-primary-ink/15",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-muted-foreground">{f.label}</span>
                <span className={cn("flex size-8 items-center justify-center rounded-lg", f.tone)}>
                  <f.icon className="size-4" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
                {n === undefined ? <Skeleton className="h-7 w-12" /> : n.toLocaleString("en-IN")}
              </div>
              {f.key === "using" && share !== null && <div className="mt-1 text-xs text-muted-foreground">{share}% of families with access</div>}
            </button>
          );
        })}
      </div>

      {filter === "never" && counts && counts.never > 0 && (
        <Note className="mt-4" title={`${pluralize(counts.never, "family hasn't", "families haven't")} signed in to the app yet`}>
          They miss absence alerts, homework and notices. A notice with the app link reaches them by SMS:{" "}
          <Link href="/notices" className="font-medium underline underline-offset-2">
            Notices
          </Link>
          . They sign in with the mobile number shown here and an SMS code; there is no password to give them.
        </Note>
      )}

      <LeaverCard onChanged={list.reload} />

      <Card className="mt-6 overflow-hidden">
        <div className="border-b p-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Name, child, admission number or mobile"
              className="pl-9"
              aria-label="Search parents"
            />
          </div>
        </div>

        {list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !list.data ? (
          <ListSkeleton rows={6} className="p-4" />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={q ? "No parent matches that" : filter === "all" ? "No parents yet" : "Nobody here"}
            description={
              q
                ? "Try part of the name, a child's name or the last digits of the number."
                : filter === "all"
                  ? "Parents appear when students are admitted with their mobile numbers."
                  : "Pick another group above."
            }
            className="py-14"
          />
        ) : (
          <>
            <Table>
              <THead>
                <TR>
                  <TH>Parent</TH>
                  <TH className="hidden md:table-cell">Children</TH>
                  <TH>App</TH>
                  <TH className="w-10">
                    <span className="sr-only">Open</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((p) => (
                  <ParentRow key={p.userId} p={p} onOpen={() => setOpen(p.userId)} />
                ))}
              </TBody>
            </Table>
            <div className="flex flex-col items-center gap-2 border-t px-5 py-3 text-sm text-muted-foreground sm:flex-row sm:justify-between">
              <span>
                Showing {rows.length.toLocaleString("en-IN")} of {(list.data.total ?? 0).toLocaleString("en-IN")}
              </span>
              {list.data.nextCursor && (
                <Button variant="outline" size="sm" loading={list.loading} onClick={() => setLimit((l) => Math.min(200, l + 50))} disabled={limit >= 200}>
                  {limit >= 200 ? "Search to narrow the list" : "Show more"}
                </Button>
              )}
            </div>
          </>
        )}
      </Card>

      <ParentSheet userId={shown} onClose={close} onChanged={list.reload} />
    </div>
  );
}

/* ------------------------------------------------- after a child leaves */

/** How long the parents of a child who left can still see past records in the app (the design's leavers rule). */
function LeaverCard({ onChanged }: { onChanged: () => void }) {
  const session = useSession();
  const canEdit = session.can("students.manage");
  const { data, setData } = useApi<LeaverSettings>("/parents/leavers");
  const [saving, setSaving] = React.useState(false);
  if (!data) return null;

  const change = async (days: LeaverDays) => {
    setSaving(true);
    try {
      const next = await api.put<LeaverSettings>("/parents/leavers", { days });
      setData(next);
      onChanged();
      toast.success(days === 0 ? "Parents lose access when a child leaves" : `Parents keep past records for ${leaverDaysLabel(days)}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
        <History className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">After a child leaves</div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {data.days === 0
            ? "Parents lose the app the day their child leaves, unless another child of theirs still studies here."
            : `Parents can still see past attendance, results and fee receipts for ${leaverDaysLabel(data.days)} after the leaving date. Nothing new reaches them.`}
          {data.inWindow > 0 && ` Right now that covers ${pluralize(data.inWindow, "child", "children")} who left.`}
        </p>
      </div>
      {canEdit ? (
        <Select
          aria-label="How long parents keep access"
          value={String(data.days)}
          disabled={saving}
          onChange={(e) => void change(Number(e.target.value) as LeaverDays)}
          className="h-9 w-full sm:w-48"
        >
          {LEAVER_DAYS.map((d) => (
            <option key={d} value={d}>
              {d === 0 ? "No access after leaving" : `For ${leaverDaysLabel(d)}`}
            </option>
          ))}
        </Select>
      ) : (
        <Badge tone="outline">{data.days === 0 ? "No access after leaving" : `For ${leaverDaysLabel(data.days)}`}</Badge>
      )}
    </Card>
  );
}

function AppBadge({ app, lastSeenAt }: { app: ParentApp; lastSeenAt: string | null }) {
  if (app === "using")
    return (
      <Badge tone="success" dot>
        {lastSeenAt ? `Seen ${timeAgo(lastSeenAt)}` : PARENT_APP_LABEL.using}
      </Badge>
    );
  if (app === "never")
    return (
      <Badge tone="warning" dot>
        {PARENT_APP_LABEL.never}
      </Badge>
    );
  return <Badge tone="neutral">{PARENT_APP_LABEL.closed}</Badge>;
}

function ParentRow({ p, onOpen }: { p: ParentListItem; onOpen: () => void }) {
  return (
    <TR className="cursor-pointer" onClick={onOpen}>
      <TD>
        <div className="flex items-center gap-3">
          <Avatar name={p.name} size={36} />
          <div className="min-w-0">
            <button
              type="button"
              className="truncate text-left font-medium hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                onOpen();
              }}
            >
              {p.name}
            </button>
            <div className="text-xs tabular-nums text-muted-foreground">{formatPhone(p.phone)}</div>
          </div>
        </div>
      </TD>
      <TD className="hidden md:table-cell">
        <div className="flex flex-wrap gap-1.5">
          {p.children.map((c) => (
            <Badge key={c.studentId} tone="outline" className={cn("font-normal", c.status !== "active" && "opacity-60")}>
              {c.name}
              {c.classLabel && <span className="text-muted-foreground">· {c.classLabel}</span>}
            </Badge>
          ))}
        </div>
      </TD>
      <TD>
        <AppBadge app={p.app} lastSeenAt={p.lastSeenAt} />
      </TD>
      <TD>
        <ChevronRight className="size-4 text-muted-foreground" />
      </TD>
    </TR>
  );
}

/* --------------------------------------------------------------- one parent */

function ParentSheet({ userId, onClose, onChanged }: { userId: string | null; onClose: () => void; onChanged: () => void }) {
  return (
    <Sheet open={Boolean(userId)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-[min(30rem,100vw)]">{userId && <ParentPanel userId={userId} onChanged={onChanged} />}</SheetContent>
    </Sheet>
  );
}

function ParentPanel({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const session = useSession();
  const canEdit = session.can("students.manage");
  const { data, error, reload, setData } = useApi<ParentDetail>(`/parents/${userId}`);
  const [changing, setChanging] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <ListSkeleton rows={4} className="p-6" />;

  const updated = (p: ParentDetail) => {
    setData(p);
    onChanged();
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="border-b px-6 pb-5 pt-6">
        <div className="flex items-center gap-3 pr-8">
          <Avatar name={data.name} size={48} />
          <div className="min-w-0">
            <SheetTitle className="truncate">{data.name}</SheetTitle>
            <SheetDescription className="mt-0.5">Parent of {pluralize(data.children.length, "child", "children")} here</SheetDescription>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <AppBadge app={data.app} lastSeenAt={data.lastSeenAt} />
          {data.devices > 0 && (
            <Badge tone="outline">
              <Smartphone /> {pluralize(data.devices, "phone")} signed in
            </Badge>
          )}
        </div>
      </div>

      <div className="space-y-6 px-6 py-5">
        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contact</h3>
          <dl className="mt-2 divide-y text-sm">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">Mobile</dt>
              <dd className="flex items-center gap-2 font-medium tabular-nums">
                {data.phone ? (
                  <a href={`tel:${data.phone}`} className="inline-flex items-center gap-1.5 hover:underline">
                    <Phone className="size-3.5 text-muted-foreground" />
                    {formatPhone(data.phone)}
                  </a>
                ) : (
                  "None"
                )}
              </dd>
            </div>
            {data.email && (
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="truncate font-medium">{data.email}</dd>
              </div>
            )}
          </dl>
        </section>

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Children</h3>
          <ul className="mt-2 space-y-2">
            {data.children.map((c) => (
              <li key={c.studentId}>
                <Link
                  href={`/students/${c.studentId}`}
                  className="flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition hover:border-primary-ink/40 hover:bg-muted/40"
                >
                  <Avatar name={c.name} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.classLabel ?? "No class this year"} · {c.admissionNo} · {RELATION_LABEL[c.relation]}
                      {c.primary && " · called first"}
                    </div>
                  </div>
                  {c.status !== "active" && <Badge tone="neutral">{c.status === "left" ? "Left" : "TC issued"}</Badge>}
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {data.app === "closed" && (
          <Note>None of their children studies here now, so the app no longer opens this school for them. Past records stay as they were.</Note>
        )}

        {canEdit && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">If something changed</h3>
            {data.otherSchools ? (
              <Note>
                {data.name} also uses another school with this number, so it can&apos;t be changed from here. To use a new number at this school, add it to the
                child as a second parent from the student&apos;s page.
              </Note>
            ) : (
              <Button variant="outline" className="w-full justify-start" onClick={() => setChanging(true)}>
                <Smartphone /> Change mobile number
              </Button>
            )}
            <Button variant="outline" className="w-full justify-start" disabled={data.devices === 0} onClick={() => setSigningOut(true)}>
              <LogOut /> Sign out of the app{data.devices === 0 ? " (not signed in)" : ""}
            </Button>
          </section>
        )}
      </div>

      {changing && <ChangeNumberDialog parent={data} onClose={() => setChanging(false)} onDone={updated} />}
      <SignOutDialog open={signingOut} parent={data} onClose={() => setSigningOut(false)} onDone={updated} />
    </div>
  );
}

/** The new number gets a code; the parent reads it out, and the office types it in. */
function ChangeNumberDialog({ parent, onClose, onDone }: { parent: ParentDetail; onClose: () => void; onDone: (p: ParentDetail) => void }) {
  const [phone, setPhone] = React.useState("");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const normal = normalizePhone(phone);
    if (!normal) return setError("Enter a 10-digit mobile number.");
    setBusy(true);
    setError(null);
    try {
      await api.post<OtpSent>(`/parents/${parent.userId}/number-code`, { phone: normal });
      setSentTo(normal);
      setCode("");
    } catch (x) {
      setError(errorMessage(x));
    } finally {
      setBusy(false);
    }
  };

  const save = async (value: string) => {
    if (!sentTo) return;
    if (value.length !== 6) return setError("Enter the 6-digit code.");
    setBusy(true);
    setError(null);
    try {
      const p = await api.put<ParentDetail>(`/parents/${parent.userId}/phone`, { phone: sentTo, code: value });
      toast.success("Mobile number changed", { description: `${parent.name} signs in with ${formatPhone(sentTo)} from now on.` });
      onDone(p);
      onClose();
    } catch (x) {
      setError(errorMessage(x));
      setCode("");
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change {parent.name.split(" ")[0]}&apos;s mobile number</DialogTitle>
          <DialogDescription>
            Now {formatPhone(parent.phone)}. A code goes to the new number; ask the parent to read it out. Their phones signed in now will need to sign in again
            with the new number.
          </DialogDescription>
        </DialogHeader>
        {!sentTo ? (
          <form onSubmit={send} className="mt-2 space-y-4">
            <Field label="New mobile number">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoFocus placeholder="98290 12345" />
            </Field>
            {error && <Note tone="danger">{error}</Note>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Send code
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form
            className="mt-2 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save(code);
            }}
          >
            <p className="text-sm">
              Code sent to <span className="font-medium tabular-nums">{formatPhone(sentTo)}</span>. It works for 5 minutes.
            </p>
            <OtpInput value={code} onChange={setCode} onComplete={(v) => void save(v)} disabled={busy} invalid={Boolean(error)} />
            {error && <Note tone="danger">{error}</Note>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setSentTo(null)}>
                Different number
              </Button>
              <Button type="submit" loading={busy}>
                Change number
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SignOutDialog({ open, parent, onClose, onDone }: { open: boolean; parent: ParentDetail; onClose: () => void; onDone: (p: ParentDetail) => void }) {
  const [busy, setBusy] = React.useState(false);
  const go = async () => {
    setBusy(true);
    try {
      onDone(await api.post<ParentDetail>(`/parents/${parent.userId}/sign-out`));
      toast.success(`${parent.name} is signed out of the app`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sign {parent.name} out of the app?</DialogTitle>
          <DialogDescription>
            {pluralize(parent.devices, "phone")} will need to sign in again with the mobile number and an SMS code. Use this for a lost or shared phone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-6">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" loading={busy} onClick={() => void go()}>
            Sign out
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
