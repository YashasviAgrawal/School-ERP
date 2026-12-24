"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Megaphone, Paperclip, PenLine, Search, SlidersHorizontal } from "lucide-react";
import { NoticeStatus, type NoticeListItem, type NoticePage } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, Input, PageHeader, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ExcelButton } from "../excel-button";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { ReadBar, StatusBadge, TAG_TONE, TagBadge, UrgentBadge, pct, whenLine } from "./shared";

export function NoticesPage() {
  return (
    <RequirePermission permission={["notices.send_school", "notices.send_own"]}>
      <Notices />
    </RequirePermission>
  );
}

type Tab = "all" | NoticeStatus;
const TABS: { v: Tab; label: string }[] = [
  { v: "all", label: "All" },
  { v: "sent", label: "Sent" },
  { v: "scheduled", label: "Scheduled" },
  { v: "draft", label: "Drafts" },
  { v: "cancelled", label: "Cancelled" },
];

function Notices() {
  const { can } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get("status");
  const status: Tab = asked && NoticeStatus.safeParse(asked).success ? (asked as Tab) : "all";
  const [typed, setTyped] = React.useState("");
  const [q, setQ] = React.useState("");

  React.useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);

  const setStatus = (v: Tab) => router.replace(v === "all" ? pathname : `${pathname}?status=${v}`, { scroll: false });

  const query = { status, q: q || undefined };
  const first = useApi<NoticePage>("/notices", query);
  const [more, setMore] = React.useState<NoticeListItem[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);

  const key = `${status}|${q}`;
  const [lastKey, setLastKey] = React.useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setMore([]);
    setNext(null);
  }

  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(first.data?.items ?? []), ...more].filter((n) => !seen.has(n.id) && seen.add(n.id));
  }, [first.data, more]);
  const cursor = more.length ? next : (first.data?.nextCursor ?? null);
  const counts = first.data?.statusCounts;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<NoticePage>("/notices", { query: { ...query, cursor } });
      setMore((m) => [...m, ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Announcements"
        title="Announcements"
        description={
          can("notices.send_school")
            ? "Tell parents, students and staff what's happening. Every notice lands in the app; SMS and WhatsApp follow the school's channel settings."
            : "Notices to the parents and students of your classes. They land in the app, and you can see who has read them."
        }
        actions={
          <>
            {(can("settings.manage") || can("notices.send_school")) && (
              <Button variant="outline" asChild>
                <Link href="/notices/settings">
                  <SlidersHorizontal /> Channels
                </Link>
              </Button>
            )}
            <ExcelButton
              path="/notices/export"
              query={{ status, q: q || undefined }}
              fileName="Notices.xlsx"
              disabled={!first.data || first.data.items.length === 0}
            />
            <Button asChild>
              <Link href="/notices/new">
                <PenLine /> Write a notice
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-1" role="tablist" aria-label="Status">
          {TABS.map((t) => {
            const n = t.v === "all" ? total : (counts?.[t.v] ?? 0);
            return (
              <button
                key={t.v}
                type="button"
                role="tab"
                aria-selected={status === t.v}
                onClick={() => setStatus(t.v)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition",
                  status === t.v ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                {counts && <span className={cn("tabular-nums text-xs", status === t.v ? "text-muted-foreground" : "text-muted-foreground/70")}>{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search by title or text" className="pl-9" aria-label="Search notices" />
        </div>
      </div>

      {first.error ? (
        <ErrorState error={first.error} onRetry={first.reload} />
      ) : !first.data ? (
        <ListSkeleton rows={5} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Megaphone}
            title={q ? "No notices match" : status === "all" ? "No notices yet" : `No ${TABS.find((t) => t.v === status)!.label.toLowerCase()} notices`}
            description={
              q
                ? "Try other words from the title or the notice."
                : status === "all"
                  ? "Write the first one: a holiday, a parent-teacher meeting, a change of timings. You'll see who has read it."
                  : "They appear here as soon as there are any."
            }
            action={
              !q &&
              status === "all" && (
                <Button asChild>
                  <Link href="/notices/new">
                    <PenLine /> Write a notice
                  </Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden transition-opacity", first.loading && "opacity-60")}>
          <ul className="divide-y">
            {items.map((n) => (
              <NoticeRow key={n.id} n={n} />
            ))}
          </ul>
          {cursor && (
            <div className="border-t p-3 text-center">
              <Button variant="ghost" onClick={loadMore} disabled={loadingMore}>
                {loadingMore && <Loader2 className="animate-spin" />} Show more
              </Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function NoticeRow({ n }: { n: NoticeListItem }) {
  const sent = n.status === "sent";
  return (
    <li>
      <Link href={`/notices/${n.id}`} className="group flex flex-col gap-3 px-5 py-4 transition hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-4">
        <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", TAG_TONE[n.tag], n.status === "cancelled" && "opacity-50")}>
          <Megaphone className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("truncate font-medium group-hover:underline", n.status === "cancelled" && "text-muted-foreground line-through")}>
              {n.title}
            </span>
            {n.urgent && <UrgentBadge />}
            <TagBadge tag={n.tag} />
            {n.needsAck && <Badge tone="outline">Needs acknowledgement</Badge>}
          </div>
          <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{n.excerpt}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/80">{n.audienceLabel}</span>
            <span>{whenLine(n)}</span>
            {n.createdByName && <span>by {n.createdByName}</span>}
            {n.attachments > 0 && (
              <span className="inline-flex items-center gap-1">
                <Paperclip className="size-3" /> {n.attachments}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:w-52 sm:flex-col sm:items-end sm:gap-1.5">
          {sent ? (
            <>
              <div className="text-sm tabular-nums">
                <span className="font-semibold">{pct(n.counts.read, n.counts.total)}%</span>
                <span className="text-muted-foreground"> read · {n.counts.total.toLocaleString("en-IN")} people</span>
              </div>
              <ReadBar {...n.counts} needsAck={n.needsAck} className="w-32 sm:w-full" />
              {n.needsAck && <div className="text-xs text-muted-foreground tabular-nums">{n.counts.acknowledged.toLocaleString("en-IN")} acknowledged</div>}
            </>
          ) : (
            <StatusBadge status={n.status} />
          )}
        </div>
      </Link>
    </li>
  );
}
