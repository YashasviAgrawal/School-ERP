"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BellRing,
  CalendarClock,
  CheckCheck,
  Copy,
  Eye,
  FileText,
  ImageIcon,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Trash2,
  TriangleAlert,
  Users,
  XCircle,
} from "lucide-react";
import { formatPhone, type NoticeDetail, type NoticeGroupStats, type ReceiptPage, type ReceiptView } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Select,
  Skeleton,
  StatCard,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { fileSize } from "@/lib/files";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ConfirmDialog } from "../confirm";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { StatusBadge, TAG_TONE, TagBadge, UrgentBadge, pct, whenLine } from "./shared";

export function NoticeDetailPage({ id }: { id: string }) {
  return (
    <RequirePermission permission={["notices.send_school", "notices.send_own"]}>
      <Detail id={id} />
    </RequirePermission>
  );
}

const AS_LABEL = { parent: "Parent", student: "Student", staff: "Staff" } as const;

function Detail({ id }: { id: string }) {
  const router = useRouter();
  const { data: n, error, reload, setData } = useApi<NoticeDetail>(`/notices/${id}`);
  const [asking, setAsking] = React.useState<"cancel" | "delete" | "send" | null>(null);
  const [receiptsKey, setReceiptsKey] = React.useState(0);

  // a notice that has just gone out: the numbers move for a while
  const sentAt = n?.status === "sent" ? n.sentAt : null;
  React.useEffect(() => {
    if (!sentAt) return;
    const until = new Date(sentAt).getTime() + 15 * 60_000;
    if (Date.now() > until) return;
    const t = setInterval(() => (Date.now() < until ? reload() : clearInterval(t)), 10_000);
    return () => clearInterval(t);
  }, [sentAt, reload]);

  const back = (
    <Link href="/notices" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" /> Notices
    </Link>
  );
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!n) {
    return (
      <div>
        {back}
        <Skeleton className="mb-6 h-36" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }

  const duplicate = async () => {
    try {
      const copy = await api.post<NoticeDetail>(`/notices/${n.id}/duplicate`);
      toast.success("Copied as a new draft");
      router.push(`/notices/${copy.id}/edit`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const sent = n.status === "sent";
  const c = n.counts;

  return (
    <div>
      {back}

      <Card className="mb-6 overflow-hidden">
        <div className={cn("h-1.5", n.urgent ? "bg-danger" : TAG_TONE[n.tag].split(" ")[0])} />
        <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={n.status} />
              {n.urgent && <UrgentBadge />}
              <TagBadge tag={n.tag} />
              {n.needsAck && (
                <Badge tone="outline">
                  <BellRing /> Needs acknowledgement
                </Badge>
              )}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{n.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
                <Users className="size-3.5" /> {n.audienceLabel}
              </span>
              <span>{whenLine(n)}</span>
              {n.createdByName && <span>by {n.createdByName}</span>}
            </div>
            {n.students.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Students it is about">
                {n.students.map((s) => (
                  <li key={s.id} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                    {s.name}
                    {s.classLabel && <span className="font-normal text-muted-foreground"> · {s.classLabel}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {n.canEdit && n.status === "draft" && (
              <Button asChild>
                <Link href={`/notices/${n.id}/edit`}>
                  <Pencil /> Edit and send
                </Link>
              </Button>
            )}
            {n.canEdit && n.status === "scheduled" && (
              <>
                <Button variant="outline" asChild>
                  <Link href={`/notices/${n.id}/edit`}>
                    <Pencil /> Edit
                  </Link>
                </Button>
                <Button onClick={() => setAsking("send")}>
                  <Send /> Send now
                </Button>
              </>
            )}
            {sent && (
              <Button variant="outline" onClick={reload}>
                <RefreshCw /> Refresh
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={duplicate}>
                  <Copy /> Duplicate as a new draft
                </DropdownMenuItem>
                {n.canEdit && n.status === "scheduled" && (
                  <DropdownMenuItem onSelect={() => setAsking("cancel")}>
                    <XCircle /> Cancel the schedule
                  </DropdownMenuItem>
                )}
                {(n.status === "draft" || n.status === "cancelled") && n.canEdit !== false && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem tone="danger" onSelect={() => setAsking("delete")}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </Card>

      {n.status === "scheduled" && n.sendAt && (
        <Note tone="info" title={`Goes out ${formatDateTime(n.sendAt)}`} className="mb-6">
          {n.students.length > 0
            ? `To ${n.audienceLabel.startsWith("Parents") ? "the parents" + n.audienceLabel.slice("Parents".length) : n.audienceLabel}. If one of them has left by then, it comes back here as a draft. You can change or cancel it until then.`
            : `To ${n.audienceLabel.charAt(0).toLowerCase() + n.audienceLabel.slice(1)}, counted again at that moment, so new admissions are included. You can change or cancel it until then.`}
        </Note>
      )}
      {n.status === "draft" && (
        <Note tone="info" title="Not sent yet" className="mb-6">
          This is a draft: no one has it. Open it to finish and send it, now or at a time.
        </Note>
      )}
      {n.status === "cancelled" && (
        <Note tone="warning" title="Cancelled before it went out" className="mb-6">
          No one got this notice. Duplicate it to send it again.
        </Note>
      )}

      {sent && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Reached" value={c.total.toLocaleString("en-IN")} icon={Users} hint={n.audienceLabel} />
          <StatCard
            label="Read"
            value={`${pct(c.read, c.total)}%`}
            icon={Eye}
            tone="info"
            hint={`${c.read.toLocaleString("en-IN")} of ${c.total.toLocaleString("en-IN")} opened it`}
          />
          {n.needsAck ? (
            <StatCard
              label="Acknowledged"
              value={`${pct(c.acknowledged, c.total)}%`}
              icon={CheckCheck}
              tone="success"
              hint={`${(c.total - c.acknowledged).toLocaleString("en-IN")} still to acknowledge`}
            />
          ) : (
            <StatCard label="Not read yet" value={(c.total - c.read).toLocaleString("en-IN")} icon={BellRing} tone="warning" hint="Filter them below to call" />
          )}
          <StatCard
            label="Sent to phones"
            value={(n.deliveries.push + n.deliveries.sms + n.deliveries.whatsapp).toLocaleString("en-IN")}
            icon={Smartphone}
            tone={n.deliveries.failed ? "danger" : "primary"}
            hint={
              <span className="grid gap-0.5">
                <span className="flex flex-wrap gap-x-2.5">
                  <span>{n.deliveries.push} app</span>
                  <span>{n.deliveries.sms} SMS</span>
                  {n.deliveries.whatsapp > 0 && <span>{n.deliveries.whatsapp} WhatsApp</span>}
                  {n.deliveries.failed > 0 && <span className="text-danger">{n.deliveries.failed} failed</span>}
                </span>
                {n.deliveries.noApp > 0 && (
                  <span>
                    {n.deliveries.noApp.toLocaleString("en-IN")} {n.deliveries.noApp === 1 ? "has" : "have"} no app yet
                  </span>
                )}
              </span>
            }
          />
        </div>
      )}

      <div className={cn("grid items-start gap-6", sent && "xl:grid-cols-[minmax(0,1fr)_380px]")}>
        <Card className="p-5 sm:p-6">
          <div className="mb-3 text-[13px] font-medium text-muted-foreground">The notice</div>
          <div className="whitespace-pre-wrap text-[15px] leading-relaxed">{n.body}</div>
          {n.files.length > 0 && (
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {n.files.map((f) => (
                <a
                  key={f.id}
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 rounded-xl border px-3 py-2 transition hover:bg-muted/50"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    {f.contentType.startsWith("image/") ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{f.name ?? "Attachment"}</span>
                    <span className="block text-xs text-muted-foreground">{fileSize(f.size)}</span>
                  </span>
                </a>
              ))}
            </div>
          )}
        </Card>

        {sent && c.total > 0 && (
          <Card className="p-5">
            <div className="mb-4 text-[13px] font-medium text-muted-foreground">Who has read it</div>
            <div className="space-y-4">
              {n.byGroup.map((g) => (
                <GroupBar key={g.key} g={g} needsAck={n.needsAck} />
              ))}
            </div>
            {n.bySection.length > 1 && (
              <>
                <div className="mb-2 mt-6 text-[13px] font-medium text-muted-foreground">By section</div>
                <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border text-sm">
                  {[...n.bySection]
                    .sort((a, b) => pct(a.read, a.total) - pct(b.read, b.total))
                    .map((s) => (
                      <li key={s.key} className="flex items-center gap-3 px-3 py-2">
                        <span className="w-16 shrink-0 font-medium">{s.label}</span>
                        <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-primary"
                            style={{ width: `${pct(n.needsAck ? s.acknowledged : s.read, s.total)}%` }}
                          />
                        </div>
                        <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                          {n.needsAck ? s.acknowledged : s.read}/{s.total}
                        </span>
                      </li>
                    ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  Lowest first: the sections to follow up with. {n.needsAck ? "Counts acknowledgements." : "Counts reads."}
                </p>
              </>
            )}
          </Card>
        )}
      </div>

      {sent && <Receipts key={receiptsKey} n={n} />}

      <ConfirmDialog
        open={asking === "send"}
        onOpenChange={(v) => !v && setAsking(null)}
        tone="default"
        title="Send it now?"
        description={
          <>
            Instead of waiting for {n.sendAt ? formatDateTime(n.sendAt) : "the time set"}, it goes to {n.audienceLabel} right away.
          </>
        }
        confirmLabel="Send now"
        onConfirm={async () => {
          const after = await api.post<NoticeDetail>(`/notices/${n.id}/send`, {});
          setData(after);
          setReceiptsKey((k) => k + 1);
          toast.success(`Sent to ${after.counts.total.toLocaleString("en-IN")} ${after.counts.total === 1 ? "person" : "people"}`);
        }}
      />
      <ConfirmDialog
        open={asking === "cancel"}
        onOpenChange={(v) => !v && setAsking(null)}
        title="Cancel the schedule?"
        description="It won't go out. The notice stays here as cancelled, and you can duplicate it to send it later."
        confirmLabel="Cancel the schedule"
        onConfirm={async () => {
          setData(await api.post<NoticeDetail>(`/notices/${n.id}/cancel`));
          toast.success("Cancelled. It won't go out.");
        }}
      />
      <ConfirmDialog
        open={asking === "delete"}
        onOpenChange={(v) => !v && setAsking(null)}
        title="Delete this notice?"
        description={`"${n.title}" goes for good. No one has received it.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.delete(`/notices/${n.id}`);
          toast.success("Deleted");
          router.push("/notices");
        }}
      />
    </div>
  );
}

function GroupBar({ g, needsAck }: { g: NoticeGroupStats; needsAck: boolean }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="font-medium">{g.label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {g.read}/{g.total} read{needsAck ? ` · ${g.acknowledged} acknowledged` : ""}
        </span>
      </div>
      <div className="relative h-2 overflow-hidden rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary/35 transition-all duration-500" style={{ width: `${pct(g.read, g.total)}%` }} />
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary transition-all duration-500"
          style={{ width: `${pct(needsAck ? g.acknowledged : g.read, g.total)}%` }}
        />
      </div>
    </div>
  );
}

type Filter = "all" | "unread" | "read" | "unacknowledged" | "acknowledged";

/** Everyone the notice went to, with whether they've read and acknowledged it; the ones who haven't, to call. */
function Receipts({ n }: { n: NoticeDetail }) {
  const [filter, setFilter] = React.useState<Filter>(n.needsAck ? "unacknowledged" : "all");
  const [group, setGroup] = React.useState<"" | "parent" | "student" | "staff">("");
  const [sectionId, setSectionId] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [q, setQ] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const query = { filter, group: group || undefined, sectionId: sectionId || undefined, q: q || undefined };
  const first = useApi<ReceiptPage>(`/notices/${n.id}/receipts`, query);
  const [more, setMore] = React.useState<ReceiptView[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const key = JSON.stringify(query);
  const [lastKey, setLastKey] = React.useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setMore([]);
    setNext(null);
  }
  const items = [...(first.data?.items ?? []), ...more];
  const cursor = more.length ? next : (first.data?.nextCursor ?? null);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<ReceiptPage>(`/notices/${n.id}/receipts`, { query: { ...query, cursor } });
      setMore((m) => [...m, ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  const filters: { v: Filter; label: string }[] = [
    { v: "all", label: "Everyone" },
    { v: "unread", label: "Not read" },
    { v: "read", label: "Read" },
    ...(n.needsAck
      ? [
          { v: "unacknowledged" as const, label: "Not acknowledged" },
          { v: "acknowledged" as const, label: "Acknowledged" },
        ]
      : []),
  ];

  return (
    <Card className="mt-6 overflow-hidden">
      <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center">
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-1" role="tablist" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f.v}
              type="button"
              role="tab"
              aria-selected={filter === f.v}
              onClick={() => setFilter(f.v)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition",
                filter === f.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-1 flex-wrap gap-2 lg:justify-end">
          {n.byGroup.length > 1 && (
            <Select value={group} onChange={(e) => setGroup(e.target.value as typeof group)} aria-label="Who" className="w-36">
              <option value="">Everyone</option>
              {n.byGroup.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </Select>
          )}
          {n.bySection.length > 1 && (
            <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Section" className="w-36">
              <option value="">All sections</option>
              {n.bySection.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
          <div className="relative min-w-48 flex-1 lg:max-w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name or student" className="pl-9" aria-label="Search people" />
          </div>
        </div>
      </div>

      {first.error ? (
        <ErrorState error={first.error} onRetry={first.reload} />
      ) : !first.data ? (
        <ListSkeleton className="p-4" rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          icon={filter === "unread" || filter === "unacknowledged" ? CheckCheck : Users}
          title={filter === "unread" ? "Everyone has read it" : filter === "unacknowledged" ? "Everyone has acknowledged it" : "No one matches"}
          description={filter === "unread" || filter === "unacknowledged" ? "Nothing to follow up here." : "Try another filter or name."}
        />
      ) : (
        <ul className={cn("divide-y transition-opacity", first.loading && "opacity-60")}>
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={r.name} size={36} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{r.name}</span>
                    <Badge tone="neutral">{AS_LABEL[r.as]}</Badge>
                    {!r.hasApp && (
                      <Badge tone="warning">
                        <TriangleAlert /> No app
                      </Badge>
                    )}
                  </div>
                  {r.about && <div className="truncate text-xs text-muted-foreground">{r.about}</div>}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 pl-12 text-xs sm:pl-0">
                {r.phone &&
                  (r.phone.startsWith("+") ? (
                    <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 tabular-nums text-muted-foreground hover:text-foreground">
                      <Phone className="size-3" /> {formatPhone(r.phone)}
                    </a>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 tabular-nums text-muted-foreground"
                      title="Only people who can see parents' details see the full number"
                    >
                      <Phone className="size-3" /> {r.phone}
                    </span>
                  ))}
                <span className={cn("inline-flex w-36 items-center gap-1", r.readAt ? "text-foreground" : "text-muted-foreground")}>
                  {r.readAt ? <Eye className="size-3.5 text-primary-ink" /> : <MessageSquareText className="size-3.5" />}
                  {r.readAt ? `Read ${timeAgo(r.readAt).toLowerCase()}` : "Not read yet"}
                </span>
                {n.needsAck && (
                  <span className={cn("inline-flex w-32 items-center gap-1", r.acknowledgedAt ? "text-success" : "text-muted-foreground")}>
                    {r.acknowledgedAt ? <CheckCheck className="size-3.5" /> : <CalendarClock className="size-3.5" />}
                    {r.acknowledgedAt ? "Acknowledged" : "Not acknowledged"}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {cursor && (
        <div className="border-t p-3 text-center">
          <Button variant="ghost" onClick={loadMore} disabled={loadingMore}>
            {loadingMore && <Loader2 className="animate-spin" />} Show more
          </Button>
        </div>
      )}
    </Card>
  );
}
