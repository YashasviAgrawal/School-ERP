import Link from "next/link";
import { Clock3, Hourglass, Inbox, Settings2 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { KIND_LABEL, REQUEST_KINDS, schoolList, type RequestKind } from "@/server/modules/requests/service";
import { getSetting } from "@/server/core/settings";
import { Avatar } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { KIND_STYLE, StatusBadge } from "@/components/requests/styles";
import { fmtDate, fmtRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Parent requests" };

const VIEWS = [
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
] as const;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string; kind?: string; route?: string; q?: string }> }) {
  const sp = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("requests")) return <ModuleOff name="Parent requests" />;
  const canAct = ctx.perms.has("requests.act");
  const canConfigure = ctx.perms.has("requests.configure");
  if (!canAct && !canConfigure) return <NoAccess what="parent requests" />;
  const view = VIEWS.find((v) => v.key === sp.view)?.key ?? "open";
  const kind = (REQUEST_KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as RequestKind) : undefined;
  const route = sp.route === "office" || sp.route === "class_teacher" ? sp.route : undefined;
  const q = sp.q?.trim().slice(0, 60) || undefined;

  const data = canAct
    ? await withAdmin(async (tx) => {
        const [rows, open, hours] = await Promise.all([
          schoolList(tx, ctx.school.id, ctx.perms, { view, kind, route, q }, 200),
          schoolList(tx, ctx.school.id, ctx.perms, { view: "open" }, 500),
          getSetting(tx, ctx.school.id, "requests.reminderAfterHours"),
        ]);
        return { rows, open, hours };
      })
    : null;

  const href = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ view: view === "open" ? undefined : view, kind, route, q, ...extra }).filter(([, v]) => v) as [string, string][]);
    const s = p.toString();
    return `/admin/requests${s ? `?${s}` : ""}`;
  };
  const now = new Date();
  const overdue = (iso: string) => data != null && now.getTime() - Date.parse(iso) > data.hours * 3600_000;
  const open = data?.open ?? [];
  const waitingLong = open.filter((r) => overdue(r.lastActivityAt)).length;

  return (
    <div>
      <PageHeader
        eyebrow="Communication"
        title="Parent requests"
        description="Leave, profile corrections, certificates, meetings and questions from parents. Class teachers handle their own class; the office sees everything."
        actions={
          canConfigure && (
            <Button asChild variant="outline">
              <Link href="/admin/requests/types">
                <Settings2 /> Request types
              </Link>
            </Button>
          )
        }
      />
      {!data ? (
        <EmptyState icon={Inbox} title="You set up request types" description="Acting on requests is for class teachers and the office. You can change what parents can ask for and where it goes." />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Open" value={open.length} icon={Inbox} tone={open.length ? "primary" : "success"} />
            <StatCard label="New, not looked at" value={open.filter((r) => r.status === "submitted").length} icon={Clock3} tone="info" />
            <StatCard label={`Waiting over ${data.hours} hours`} value={waitingLong} icon={Hourglass} tone={waitingLong ? "warning" : "success"} hint="Handlers get a reminder" />
            <StatCard label="Leave applications open" value={open.filter((r) => r.kind === "leave").length} icon={KIND_STYLE.leave.icon} tone="info" />
          </div>

          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <nav className="inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
                {VIEWS.map((v) => (
                  <Link key={v.key} href={href({ view: v.key === "open" ? undefined : v.key })} className={cn("inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium transition hover:text-foreground", view === v.key && "bg-card text-foreground shadow-soft")}>
                    {v.label}
                    {v.key === "open" && <span className="ml-1.5 rounded-full bg-muted-foreground/10 px-1.5 text-[11px] tabular-nums">{open.length}</span>}
                  </Link>
                ))}
              </nav>
              <div className="flex flex-wrap gap-1.5">
                {REQUEST_KINDS.map((k) => {
                  const K = KIND_STYLE[k];
                  const on = kind === k;
                  return (
                    <Link key={k} href={href({ kind: on ? undefined : k })} className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition", on ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted")}>
                      <K.icon className="size-3.5" /> {KIND_LABEL[k]}
                    </Link>
                  );
                })}
                <Link href={href({ route: route === "office" ? undefined : "office" })} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition", route === "office" ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-muted")}>
                  For the office
                </Link>
              </div>
            </div>
            <UrlSearch placeholder="Search by child's name" />
          </div>

          {!data.rows.length ? (
            <EmptyState
              icon={Inbox}
              title={view === "open" && !kind && !q && !route ? "All caught up" : "No requests here"}
              description={view === "open" && !kind && !q && !route ? "New requests from parents show up here, oldest first." : "Try another filter."}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
              <Table>
                <THead>
                  <TR>
                    <TH>Child</TH>
                    <TH>Request</TH>
                    <TH>Goes to</TH>
                    <TH>{view === "closed" ? "Closed" : "Raised"}</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.rows.map((r) => {
                    const K = KIND_STYLE[r.kind];
                    const late = (r.status === "submitted" || r.status === "in_review") && overdue(r.lastActivityAt);
                    return (
                      <TR key={r.id} className="group relative">
                        <TD>
                          <Link href={`/admin/requests/${r.id}`} className="flex items-center gap-3 after:absolute after:inset-0">
                            <Avatar name={r.student.name} src={r.student.photo} size={34} />
                            <span className="min-w-0">
                              <span className="block truncate font-medium group-hover:text-primary">{r.student.name}</span>
                              <span className="block text-xs text-muted-foreground">{r.student.label ? `Class ${r.student.label}` : "No class"}</span>
                            </span>
                          </Link>
                        </TD>
                        <TD className="max-w-md">
                          <span className="flex items-start gap-2.5">
                            <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg", K.tone)}>
                              <K.icon className="size-3.5" />
                            </span>
                            <span className="min-w-0">
                              <span className="block font-medium">{r.type}</span>
                              <span className="line-clamp-1 text-xs text-muted-foreground">{r.summary}</span>
                            </span>
                          </span>
                        </TD>
                        <TD className="whitespace-nowrap text-sm text-muted-foreground">{r.route === "office" ? "Office" : "Class teacher"}</TD>
                        <TD className={cn("whitespace-nowrap text-sm", late ? "font-medium text-warning" : "text-muted-foreground")}>
                          {view === "closed" ? fmtDate(r.lastActivityAt, "short") : fmtRelative(r.createdAt)}
                        </TD>
                        <TD>
                          <StatusBadge status={r.status} />
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
