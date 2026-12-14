"use client";
import * as React from "react";
import { ChevronDown, Eye, History, KeyRound, LogIn, Search, ShieldCheck, UserCog, X, type LucideIcon } from "lucide-react";
import { AUDIT_ACTIONS, permissionInfo, type AuditEntryView, type AuditPage as Page } from "@erp/contracts";
import { Avatar, Badge, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger, cn, toast } from "@erp/ui";
import { PlatformVisits } from "./platform-visits";
import { api, errorMessage } from "@/lib/api";
import { dayLabel, formatTime, indiaDay } from "@/lib/format";
import { ErrorState, RequirePermission } from "../page-state";

const KINDS = [
  { v: "", label: "All changes" },
  { v: "role.", label: "Roles and permissions" },
  { v: "member.", label: "Team access" },
  { v: "auth.", label: "Sign-ins and passwords" },
];

const ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  auth: { icon: LogIn, tone: "bg-info-soft text-info" },
  role: { icon: ShieldCheck, tone: "bg-primary/10 text-primary" },
  member: { icon: UserCog, tone: "bg-success-soft text-success" },
};

export function AuditPage() {
  return (
    <RequirePermission permission="audit.view">
      <PageHeader
        eyebrow="Settings"
        title="Audit log"
        description="Every sensitive change in your school: who made it, when, and what it was before. Entries can't be edited or deleted."
      />
      <Tabs defaultValue="changes">
        <TabsList className="mb-5">
          <TabsTrigger value="changes">
            <History /> Changes
          </TabsTrigger>
          <TabsTrigger value="visits">
            <Eye /> Platform visits
          </TabsTrigger>
        </TabsList>
        <TabsContent value="changes">
          <Audit />
        </TabsContent>
        <TabsContent value="visits">
          <PlatformVisits />
        </TabsContent>
      </Tabs>
    </RequirePermission>
  );
}

function Audit() {
  const [typed, setTyped] = React.useState("");
  const [filters, setFilters] = React.useState({ q: "", action: "", from: "", to: "" });
  const fkey = JSON.stringify(filters);
  const [retry, setRetry] = React.useState(0);
  // the entries shown belong to one set of filters; new filters load afresh
  const [page, setPage] = React.useState<{ key: string | null; items: AuditEntryView[]; cursor: string | null; error?: unknown }>({
    key: null,
    items: [],
    cursor: null,
  });
  const [more, setMore] = React.useState(false);

  React.useEffect(() => {
    let stale = false;
    const f = JSON.parse(fkey) as typeof filters;
    api.get<Page>("/audit", { query: { ...f, limit: 40 } }).then(
      (p) => !stale && setPage({ key: fkey, items: p.items, cursor: p.nextCursor }),
      (error: unknown) => !stale && setPage({ key: fkey, items: [], cursor: null, error }),
    );
    return () => {
      stale = true;
    };
  }, [fkey, retry]);

  const loadMore = async () => {
    if (!page.cursor) return;
    setMore(true);
    try {
      const p = await api.get<Page>("/audit", { query: { ...filters, cursor: page.cursor, limit: 40 } });
      setPage((cur) => (cur.key === fkey ? { ...cur, items: [...cur.items, ...p.items], cursor: p.nextCursor } : cur));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMore(false);
    }
  };

  const loading = page.key !== fkey;
  const items = page.items;
  const cursor = page.cursor;

  const days = React.useMemo(() => {
    const out: { day: string; items: AuditEntryView[] }[] = [];
    for (const it of items) {
      const day = indiaDay(it.at);
      const last = out[out.length - 1];
      if (last?.day === day) last.items.push(it);
      else out.push({ day, items: [it] });
    }
    return out;
  }, [items]);

  const filtered = Boolean(filters.q || filters.action || filters.from || filters.to);

  return (
    <div>
      <Card className="mb-6 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Search by person, role or change"
            className="pl-9"
            aria-label="Search the audit log"
          />
        </div>
        <Select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} className="lg:w-56" aria-label="Kind of change">
          {KINDS.map((k) => (
            <option key={k.v} value={k.v}>
              {k.label}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            aria-label="From"
            className="w-40"
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            aria-label="To"
            className="w-40"
          />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setTyped("");
              setFilters({ q: "", action: "", from: "", to: "" });
            }}
          >
            <X /> Clear
          </Button>
        )}
      </Card>

      {page.error && !loading ? (
        <ErrorState error={page.error} onRetry={() => setRetry((r) => r + 1)} />
      ) : loading && items.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={History}
            title={filtered ? "Nothing matches" : "Nothing logged yet"}
            description={filtered ? "Try a wider date range or another search." : "Sign-ins, role changes and team access changes appear here as they happen."}
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {days.map((d) => (
            <section key={d.day}>
              <h2 className="sticky top-16 z-10 -mx-1 mb-3 bg-background/85 px-1 py-1.5 text-sm font-semibold backdrop-blur">{dayLabel(d.day)}</h2>
              <Card className="divide-y overflow-hidden">
                {d.items.map((it) => (
                  <Entry key={it.id} it={it} />
                ))}
              </Card>
            </section>
          ))}
          {cursor && (
            <div className="flex justify-center">
              <Button variant="outline" loading={more} onClick={() => void loadMore()}>
                Show older entries
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

/** The entry as a sentence after the actor's name: plain words, with the person or role in bold. */
function sentence(it: AuditEntryView): React.ReactNode {
  const a = asObj(it.after);
  const who = it.subject ? <b className="font-semibold">{it.subject}</b> : "someone";
  const role = typeof a.role === "string" ? <b className="font-semibold">{a.role}</b> : null;
  switch (it.action) {
    case "auth.sign_in":
      return <>signed in {typeof a.method === "string" ? (METHODS[a.method] ?? "") : ""}</>;
    case "auth.password_changed":
      return "changed their password";
    case "auth.password_set":
      return "set a password";
    case "role.create":
      return <>created the role {who}</>;
    case "role.update":
      return <>edited the role {who}</>;
    case "role.permissions":
      return <>changed what {who} can do</>;
    case "role.delete":
      return <>deleted the role {who}</>;
    case "member.add":
      return (
        <>
          gave {who} access{role && <> as {role}</>}
        </>
      );
    case "member.role":
      return (
        <>
          changed {who}&apos;s role{role && <> to {role}</>}
        </>
      );
    case "member.status":
      return a.status === "suspended" ? <>suspended {who}</> : <>restored access for {who}</>;
    case "member.sign_out":
      return <>signed {who} out on every device</>;
    default: {
      const what = AUDIT_ACTIONS[it.action] ?? it.action;
      return (
        <>
          {what.charAt(0).toLowerCase() + what.slice(1)} {it.subject && who}
        </>
      );
    }
  }
}

const METHODS: Record<string, string> = { password: "with a password", otp: "with an SMS code", student: "as a student", switch: "by switching school" };

function Entry({ it }: { it: AuditEntryView }) {
  const [open, setOpen] = React.useState(false);
  const family = it.action.split(".")[0]!;
  const look = ICONS[family] ?? { icon: KeyRound, tone: "bg-muted text-muted-foreground" };
  const after = asObj(it.after);
  const changes = diff(it);
  const signIn = it.action === "auth.sign_in";

  return (
    <div className="px-4 py-3.5 sm:px-5">
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          <Avatar name={it.actor.name} size={36} />
          <span className={cn("absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full ring-2 ring-card", look.tone)}>
            <look.icon className="size-3" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug">
            <span className="font-semibold">{it.actor.name}</span> <span className="text-muted-foreground [&_b]:text-foreground">{sentence(it)}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="tabular-nums">{formatTime(it.at)}</span>
            {signIn && typeof after.device === "string" && <span>{after.device}</span>}
            {it.ip && <span className="font-mono">{it.ip}</span>}
            {it.actor.type === "platform" && <Badge tone="warning">Support access</Badge>}
          </div>
          {open && changes.length > 0 && (
            <ul className="mt-3 space-y-1.5 rounded-xl border bg-muted/30 p-3 text-[13px]">
              {changes.map((c, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-medium">{c.label}</span>
                  {c.before !== undefined && <span className="rounded bg-danger-soft px-1.5 text-danger line-through decoration-danger/50">{c.before}</span>}
                  {c.after !== undefined && <span className="rounded bg-success-soft px-1.5 text-success">{c.after}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {changes.length > 0 && !signIn && (
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="shrink-0 text-muted-foreground">
            {open ? "Hide" : "Details"} <ChevronDown className={cn("transition", open && "rotate-180")} />
          </Button>
        )}
      </div>
    </div>
  );
}

const SCOPE: Record<string, string> = { all: "All classes", assigned: "Own classes" };
const KEY_LABEL: Record<string, string> = {
  status: "Access",
  role: "Role",
  name: "Name",
  description: "Description",
  color: "Colour",
  permissions: "Permissions",
  existingPerson: "Already had an account",
  passwordSet: "First password set",
  devices: "Devices signed out",
};
const VALUE_LABEL: Record<string, string> = { active: "Active", suspended: "Suspended", true: "Yes", false: "No" };

const show = (v: unknown) =>
  v === null || v === undefined || v === "" ? "None" : typeof v === "object" ? JSON.stringify(v) : (VALUE_LABEL[String(v)] ?? String(v));

/** Before and after, as lines a person can read. */
function diff(it: AuditEntryView): { label: string; before?: string; after?: string }[] {
  const b = asObj(it.before);
  const a = asObj(it.after);
  if (it.action === "role.permissions") {
    const pb = asObj(b.permissions);
    const pa = asObj(a.permissions);
    return [...new Set([...Object.keys(pb), ...Object.keys(pa)])].map((k) => ({
      label: permissionInfo(k)?.label ?? k,
      before: k in pb ? (permissionInfo(k)?.assignable ? SCOPE[String(pb[k])] : "On") : undefined,
      after: k in pa ? (permissionInfo(k)?.assignable ? SCOPE[String(pa[k])] : "On") : "Off",
    }));
  }
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => show(b[k]) !== show(a[k]));
  return keys.map((k) => ({
    label: KEY_LABEL[k] ?? k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
    before: k in b ? show(b[k]) : undefined,
    after: k in a ? show(a[k]) : undefined,
  }));
}
