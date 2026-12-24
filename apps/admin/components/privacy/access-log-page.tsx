"use client";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CreditCard, Eye, FileBarChart2, FileText, History, IdCard, X, type LucideIcon } from "lucide-react";
import { ACCESS_COALESCE_MINUTES, RECORD_AREAS, type AccessLogPage as LogPage, type RecordAccessView, type RecordArea } from "@erp/contracts";
import { Avatar, Badge, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { dayLabel, formatDateTime, formatTime, indiaDay, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { useSession } from "@/lib/session";
import { Note } from "../bits";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { StudentPicker } from "../students/student-picker";
import { PrivacyTabs } from "./shared";

const AREA_ICON: Record<RecordArea, LucideIcon> = {
  profile: IdCard,
  documents: FileText,
  fees: CreditCard,
  marks: FileBarChart2,
  report_card: FileBarChart2,
};

const AREA_VERB: Record<RecordArea, string> = {
  profile: "opened the profile of",
  documents: "opened a document of",
  fees: "looked at the fees of",
  marks: "looked at the marks of",
  report_card: "opened the report card of",
};

export function AccessLogPage() {
  return (
    <RequirePermission permission="privacy.manage">
      <AccessLog />
    </RequirePermission>
  );
}

type Pick = { id: string; name: string | null };

function AccessLog() {
  const params = useSearchParams();
  const [student, setStudent] = React.useState<Pick | null>(() => (params.get("studentId") ? { id: params.get("studentId")!, name: null } : null));
  const [user, setUser] = React.useState<Pick | null>(null);
  const [area, setArea] = React.useState<RecordArea | "">("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");

  const query = { studentId: student?.id, userId: user?.id, area: area || undefined, from: from || undefined, to: to || undefined };
  const first = useApi<LogPage>("/privacy/access-log", query);
  const [more, setMore] = React.useState<RecordAccessView[]>([]);
  const [next, setNext] = React.useState<string | null>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);

  const key = JSON.stringify(query);
  const [lastKey, setLastKey] = React.useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setMore([]);
    setNext(null);
  }
  const items = React.useMemo(() => {
    const seen = new Set<string>();
    return [...(first.data?.items ?? []), ...more].filter((r) => !seen.has(r.id) && seen.add(r.id));
  }, [first.data, more]);
  const cursor = more.length ? next : (first.data?.nextCursor ?? null);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.get<LogPage>("/privacy/access-log", { query: { ...query, cursor } });
      setMore((m) => [...m, ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  };

  // the student's name for the chip, when the page was opened from their profile
  const studentName = student?.name ?? items.find((i) => i.student.id === student?.id)?.student.name ?? "this student";
  const filtered = !!(student || user || area || from || to);

  // grouped by India day, newest first
  const days = React.useMemo(() => {
    const out: { day: string; items: RecordAccessView[] }[] = [];
    for (const it of items) {
      const d = indiaDay(it.at);
      if (out.at(-1)?.day !== d) out.push({ day: d, items: [] });
      out.at(-1)!.items.push(it);
    }
    return out;
  }, [items]);

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Settings"
        title="Privacy"
        description="What parents have agreed to, what families have asked about their data, and who has opened a child's record."
      />
      <PrivacyTabs />

      <Note className="mb-6" title="Who opened a child's record">
        Every time a member of staff opens a child&apos;s profile, documents, fees or report card, it is written here and can&apos;t be changed. Looks at the
        same record by the same person within {ACCESS_COALESCE_MINUTES} minutes count once.
      </Note>

      <Card className="mb-6 p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_auto]">
          <div>
            {student ? (
              <Chip label={`Only ${studentName}`} onClear={() => setStudent(null)} />
            ) : (
              <StudentPicker value={null} onChange={(s) => s && setStudent({ id: s.id, name: s.name })} status="all" />
            )}
          </div>
          <Select value={area} onChange={(e) => setArea(e.target.value as RecordArea | "")} aria-label="What was opened">
            <option value="">Everything</option>
            {(Object.keys(RECORD_AREAS) as RecordArea[]).map((a) => (
              <option key={a} value={a}>
                {RECORD_AREAS[a]}
              </option>
            ))}
          </Select>
          <div className="flex items-center gap-1.5">
            <Input type="date" aria-label="From" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="date" aria-label="To" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
        </div>
        {(user || filtered) && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {user && <Chip label={`Only ${user.name}`} onClear={() => setUser(null)} />}
            {filtered && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStudent(null);
                  setUser(null);
                  setArea("");
                  setFrom("");
                  setTo("");
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
        )}
      </Card>

      {first.error && !first.data ? (
        <ErrorState error={first.error} onRetry={first.reload} />
      ) : !first.data ? (
        <ListSkeleton rows={6} />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Eye}
            title={filtered ? "No one has opened a record like that" : "No records opened yet"}
            description={
              filtered ? "Try other dates, or clear the filters." : "When staff open a child's profile, documents, fees or report card, it shows here."
            }
          />
        </Card>
      ) : (
        <div className={cn("space-y-6 transition-opacity", first.loading && "opacity-60")}>
          {days.map((d) => (
            <section key={d.day}>
              <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{dayLabel(d.day)}</h2>
              <Card className="overflow-hidden">
                <ul className="divide-y">
                  {d.items.map((it) => (
                    <AccessRow
                      key={it.id}
                      it={it}
                      onUser={it.userId && !user ? () => setUser({ id: it.userId!, name: it.actorName }) : undefined}
                      onStudent={!student ? () => setStudent({ id: it.student.id, name: it.student.name }) : undefined}
                    />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
          {cursor && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => void loadMore()} loading={loadingMore}>
                Show earlier
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Chip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex h-10 items-center gap-1 rounded-xl border bg-primary/5 pl-3 pr-1 text-sm font-medium">
      {label}
      <button
        type="button"
        onClick={onClear}
        aria-label={`Remove: ${label}`}
        className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </span>
  );
}

function AccessRow({ it, onUser, onStudent }: { it: RecordAccessView; onUser?: () => void; onStudent?: () => void }) {
  const Icon = AREA_ICON[it.area];
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <Avatar name={it.actorName} size={36} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="leading-snug">
          {onUser ? (
            <button type="button" onClick={onUser} className="font-semibold hover:underline" title={`Only ${it.actorName}`}>
              {it.actorName}
            </button>
          ) : (
            <b className="font-semibold">{it.actorName}</b>
          )}{" "}
          <span className="text-muted-foreground">({it.roleName})</span> {AREA_VERB[it.area]}{" "}
          {onStudent ? (
            <button type="button" onClick={onStudent} className="font-semibold hover:underline" title={`Only ${it.student.name}`}>
              {it.student.name}
            </button>
          ) : (
            <b className="font-semibold">{it.student.name}</b>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          <span title={formatDateTime(it.at)}>{formatTime(it.at)}</span> · {it.student.admissionNo}
          {it.ip && <> · from {it.ip}</>}
        </p>
      </div>
      <Badge tone="neutral" className="hidden gap-1 sm:inline-flex">
        <Icon className="size-3.5" />
        {RECORD_AREAS[it.area]}
      </Badge>
    </li>
  );
}

/** On a student's profile: the last few people who opened their record, for those who handle privacy. */
export function RecordAccessPanel({ studentId }: { studentId: string }) {
  const { can } = useSession();
  const allowed = can("privacy.manage");
  const log = useApi<LogPage>(allowed ? "/privacy/access-log" : null, { studentId, limit: 8 });
  if (!allowed) return null;
  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <History className="size-4 text-muted-foreground" /> Who opened this record
        </h2>
        <Link href={`/privacy/access-log?studentId=${studentId}`} className="text-sm font-medium text-primary-ink hover:underline">
          See all
        </Link>
      </div>
      {log.error && !log.data ? (
        <p className="text-sm text-muted-foreground">{errorMessage(log.error)}</p>
      ) : !log.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 rounded-lg" />
          ))}
        </div>
      ) : log.data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one yet.</p>
      ) : (
        <ul className="space-y-3">
          {log.data.items.map((it) => (
            <li key={it.id} className="flex items-center gap-3">
              <Avatar name={it.actorName} size={28} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{it.actorName}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {RECORD_AREAS[it.area]} · <span title={formatDateTime(it.at)}>{timeAgo(it.at)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
