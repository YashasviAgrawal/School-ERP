"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlarmClock, Check, CheckCheck, Download, FileBadge, Inbox, MessageSquareText, Search, Send, Settings2, X } from "lucide-react";
import {
  CERTIFICATE_LABEL,
  CORRECTION_FIELD_LABEL,
  REMIND_HOURS,
  REQUEST_KINDS,
  REQUEST_KIND_INFO,
  REQUEST_STATUS_LABEL,
  leaveDaysLabel,
  type RequestDetail,
  type RequestKind,
  type RequestList,
  type RequestSettings,
  type RequestView,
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
  StatCard,
  Textarea,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { downloadFile } from "@/lib/files";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { KIND_LOOK, KindIcon, StatusBadge, correctionValue, leaveRange, requestLine, waited } from "./shared";

export function RequestsPage() {
  return (
    <RequirePermission permission="requests.handle">
      <Requests />
    </RequirePermission>
  );
}

type Filter = "open" | "closed" | "all";

function Requests() {
  const session = useSession();
  const everyone = session.me?.permissions["requests.handle"] === "all";
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = params.get("open");
  const [filter, setFilter] = React.useState<Filter>("open");
  const [kind, setKind] = React.useState<RequestKind | "">("");
  const [q, setQ] = React.useState("");
  const search = React.useDeferredValue(q.trim());
  const list = useApi<RequestList>("/requests", { status: filter, kind: kind || undefined, q: search || undefined, limit: 100 });
  const settings = useApi<RequestSettings>("/requests/settings");
  const [editing, setEditing] = React.useState(false);

  const show = (id: string | null) => router.replace(id ? `${pathname}?open=${id}` : pathname, { scroll: false });
  const [exporting, setExporting] = React.useState(false);
  // the list as it stands (open, closed or all, the kind and the search), every page
  const exportSheet = async () => {
    setExporting(true);
    try {
      const qs = new URLSearchParams({ status: filter, ...(kind ? { kind } : {}), ...(search ? { q: search } : {}) });
      await downloadFile(`/requests/export?${qs}`, "Parent requests.xlsx");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Communication"
        title="Parent requests"
        description={
          everyone
            ? "Leave, meetings, questions, certificates and corrections parents send from the app. Leave, meetings and questions go to each class teacher; certificates and corrections come to the office."
            : "Leave, meetings and questions from the parents of the sections you are class teacher of."
        }
        actions={
          <>
            {session.can("settings.manage") ? (
              <Button variant="outline" onClick={() => setEditing(true)} disabled={!settings.data}>
                <Settings2 /> Settings
              </Button>
            ) : null}
            <Button variant="outline" onClick={exportSheet} loading={exporting} disabled={!list.data || list.data.items.length === 0}>
              <Download /> Excel
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {!list.data ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)
        ) : (
          <>
            <StatCard
              label="Waiting for an answer"
              value={list.data.counts.open}
              icon={Inbox}
              tone={list.data.counts.open ? "warning" : "success"}
              hint={list.data.counts.open ? "Oldest first, so no one waits longest." : "Nothing waiting right now."}
            />
            <StatCard
              label="Past the reminder"
              value={list.data.counts.overdue}
              icon={AlarmClock}
              tone={list.data.counts.overdue ? "danger" : "primary"}
              hint={
                settings.data?.remindAfterHours
                  ? `Open more than ${settings.data.remindAfterHours} hours: whoever handles it has been reminded.`
                  : "The school sends no reminders."
              }
            />
            <StatCard
              label="Parents can ask for"
              value={
                <span className="block text-base leading-snug">{settings.data ? settings.data.kinds.map((k) => KIND_LOOK[k].short).join(", ") : "…"}</span>
              }
              icon={MessageSquareText}
              tone="info"
              hint="From Requests in the app, for each child."
            />
          </>
        )}
      </div>

      <div className="mb-4 mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex self-start rounded-xl bg-muted p-1" role="radiogroup" aria-label="Which requests">
          {(
            [
              ["open", "Waiting"],
              ["closed", "Closed"],
              ["all", "All"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={filter === k}
              onClick={() => setFilter(k)}
              className={cn("h-8 rounded-lg px-3 text-sm font-medium text-muted-foreground transition", filter === k && "bg-card text-foreground shadow-soft")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={kind} onChange={(e) => setKind(e.target.value as RequestKind | "")} aria-label="Kind of request" className="sm:w-48">
            <option value="">Every kind</option>
            {REQUEST_KINDS.map((k) => (
              <option key={k} value={k}>
                {REQUEST_KIND_INFO[k].label}
              </option>
            ))}
          </Select>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Child's name or admission no." aria-label="Search requests" className="pl-9" />
          </div>
        </div>
      </div>

      {list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <ListSkeleton rows={4} />
      ) : list.data.items.length === 0 ? (
        <Card>
          <EmptyState
            icon={filter === "open" ? CheckCheck : Inbox}
            title={search || kind ? "No requests match" : filter === "open" ? "All caught up" : "No closed requests yet"}
            description={
              search || kind
                ? "Try another name, or every kind."
                : filter === "open"
                  ? "When a parent applies for leave, asks for a meeting or a certificate, or spots a mistake on their child's record, it appears here."
                  : "Approved, rejected and resolved requests stay here with their whole conversation."
            }
          />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden transition-opacity", list.loading && "opacity-60")}>
          <ul className="divide-y">
            {list.data.items.map((r) => (
              <Row key={r.id} r={r} onOpen={() => show(r.id)} />
            ))}
          </ul>
          {list.data.nextCursor && (
            <p className="border-t px-5 py-3 text-sm text-muted-foreground">Showing the first 100. Search for a child to find others.</p>
          )}
        </Card>
      )}

      <Sheet open={!!openId} onOpenChange={(v) => !v && show(null)}>
        <SheetContent className="w-[min(34rem,100vw)]">
          {openId && (
            <RequestPanel
              id={openId}
              onChanged={() => {
                list.reload();
              }}
            />
          )}
        </SheetContent>
      </Sheet>
      {editing && settings.data && <SettingsDialog settings={settings.data} onClose={() => setEditing(false)} onSaved={(s) => settings.setData(s)} />}
    </div>
  );
}

function Row({ r, onOpen }: { r: RequestView; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-4 px-5 py-4 text-left transition hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
      >
        <KindIcon kind={r.kind} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold">{r.student.name}</span>
            <span className="text-sm text-muted-foreground">{r.student.section}</span>
            <span className="text-sm text-muted-foreground">·</span>
            <span className="text-sm font-medium">{requestLine(r)}</span>
          </div>
          {r.details && <p className="mt-1 line-clamp-1 text-sm text-foreground/75">&ldquo;{r.details}&rdquo;</p>}
          <p className="mt-1 text-xs text-muted-foreground">
            {r.raisedBy} · <span title={formatDateTime(r.raisedAt)}>{timeAgo(r.raisedAt)}</span> · with {r.handler === "The office" ? "the office" : r.handler}
            {r.last && r.last.body && r.last.fromSchool !== false && r.last.status !== "submitted" ? ` · last: ${r.last.who}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusBadge status={r.status} />
          {r.overdue && (
            <Badge tone="danger">
              <AlarmClock /> {waited(r.raisedAt)}
            </Badge>
          )}
        </div>
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ the request */

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** A date and time for a meeting, in the school's (India) time. */
const meetingIso = (date: string, time: string) => (date && time ? `${date}T${time}:00+05:30` : null);

const ISSUED_STATE: Record<NonNullable<RequestDetail["issued"]>["state"], string> = {
  making: "PDF being made",
  ready: "In the parent's app",
  failed: "PDF failed: retry it on the Certificates page",
  cancelled: "Cancelled",
};

function RequestPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const session = useSession();
  const { data: r, error, reload, setData } = useApi<RequestDetail>(`/requests/${id}`);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [value, setValue] = React.useState<string | null>(null);
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");

  if (error && !r) return <ErrorState error={error} onRetry={reload} />;
  if (!r)
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40" />
        <Skeleton className="h-24" />
      </div>
    );

  const open = r.status === "submitted" || r.status === "in_review";
  const anything = r.can.comment || r.can.review || r.can.approve || r.can.reject || r.can.resolve;
  const shownValue = value ?? r.value ?? "";
  const first = r.student.name.split(" ")[0];

  const send = async (what: "comment" | "review" | "approve" | "reject" | "resolve") => {
    setProblem(null);
    const text = note.trim();
    if (what === "comment" && !text) return setProblem("Write your reply first.");
    if (what === "reject" && text.length < 3) return setProblem(`Say why, in the box above: ${first}'s parent reads it in the app.`);
    if (what === "approve" && r.kind === "meeting" && !meetingIso(date, time)) return setProblem("Pick the day and time the parent should come.");
    setBusy(what);
    try {
      const next =
        what === "comment"
          ? await api.post<RequestDetail>(`/requests/${r.id}/comments`, { body: text })
          : await api.patch<RequestDetail>(`/requests/${r.id}`, {
              action: what,
              note: text || undefined,
              ...(what === "approve" && r.kind === "meeting" ? { meetingAt: meetingIso(date, time) } : {}),
              ...(what === "approve" && r.kind === "profile" && r.field !== "other" ? { value: shownValue } : {}),
            });
      setData(next);
      setNote("");
      onChanged();
      toast.success(
        what === "comment"
          ? "Reply sent"
          : what === "review"
            ? "Marked as in review"
            : `${REQUEST_KIND_INFO[r.kind].label} ${REQUEST_STATUS_LABEL[next.status].toLowerCase()}`,
        { description: what === "approve" && r.kind === "leave" ? `${first}'s registers show Leave on those days.` : "The parent has been told in the app." },
      );
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b px-6 pb-4 pt-6">
        <div className="flex items-start gap-3 pr-8">
          <KindIcon kind={r.kind} />
          <div className="min-w-0">
            <SheetTitle className="text-base">{REQUEST_KIND_INFO[r.kind].label}</SheetTitle>
            <SheetDescription>
              <Link href={`/students/${r.student.id}`} className="font-medium text-foreground hover:underline">
                {r.student.name}
              </Link>{" "}
              · {r.student.section} · {r.student.admissionNo}
            </SheetDescription>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={r.status} />
          {r.overdue && (
            <Badge tone="danger">
              <AlarmClock /> Waiting {waited(r.raisedAt)}
            </Badge>
          )}
          <span className="text-muted-foreground">With {r.handler === "The office" ? "the office" : r.handler}</span>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
        <dl className="divide-y rounded-xl border px-4">
          <Fact label="Asked by">
            {r.raisedBy} <span className="text-muted-foreground">· {formatDateTime(r.raisedAt)}</span>
          </Fact>
          {r.kind === "leave" && r.from && r.to && (
            <Fact label="Away">
              {leaveRange(r.from, r.to)}
              {r.days !== null && <span className="text-muted-foreground"> · {leaveDaysLabel(r.days)}</span>}
            </Fact>
          )}
          {r.kind === "certificate" && r.certificate && <Fact label="Certificate">{CERTIFICATE_LABEL[r.certificate]}</Fact>}
          {r.issued && (
            <Fact label="Issued">
              <Link href={`/certificates?q=${encodeURIComponent(r.issued.number)}`} className="font-medium tabular-nums hover:underline">
                {r.issued.number}
              </Link>
              <span className="text-muted-foreground"> · {ISSUED_STATE[r.issued.state]}</span>
            </Fact>
          )}
          {r.kind === "profile" && r.field && (
            <>
              <Fact label="Detail">{CORRECTION_FIELD_LABEL[r.field]}</Fact>
              {r.field !== "other" && (
                <Fact label="On the record">
                  {r.current ? correctionValue(r.field, r.current) : <span className="text-muted-foreground">Not filled in</span>}
                </Fact>
              )}
              <Fact label="Should be">
                <span className="font-medium">{correctionValue(r.field, r.value)}</span>
              </Fact>
            </>
          )}
          {r.details && (
            <Fact
              label={
                r.kind === "leave" ? "Reason" : r.kind === "certificate" ? "For" : r.kind === "query" ? "Question" : r.kind === "meeting" ? "About" : "Note"
              }
            >
              <span className="whitespace-pre-line">{r.details}</span>
            </Fact>
          )}
          {r.meetingAt && <Fact label="Meeting">{formatDateTime(r.meetingAt)}</Fact>}
          {r.decidedBy && r.decidedAt && (
            <Fact label={REQUEST_STATUS_LABEL[r.status]}>
              {r.decidedBy} <span className="text-muted-foreground">· {formatDateTime(r.decidedAt)}</span>
            </Fact>
          )}
        </dl>

        {r.kind === "certificate" && open && session.can("certificates.issue") && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4">
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-medium">Issue the certificate from here</div>
              <div className="text-muted-foreground">The request is resolved with it, and {first}&apos;s parent downloads it in the app.</div>
            </div>
            <Button asChild size="sm">
              <Link href={`/certificates?request=${r.id}`}>
                <FileBadge /> Issue certificate
              </Link>
            </Button>
          </div>
        )}

        <section aria-label="Conversation">
          <h3 className="mb-3 text-sm font-semibold">Conversation</h3>
          <ol className="relative space-y-4 border-l pl-5">
            {r.thread.map((t) => (
              <li key={t.id} className="relative">
                <span
                  className={cn(
                    "absolute -left-[26px] top-1 size-3 rounded-full border-2 border-background",
                    t.fromSchool ? "bg-primary" : "bg-muted-foreground/50",
                  )}
                />
                <div className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className="font-medium">{t.who}</span>
                  {t.status && (
                    <span className="text-muted-foreground">
                      {t.status === "submitted" ? "sent the request" : `marked it ${REQUEST_STATUS_LABEL[t.status].toLowerCase()}`}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground" title={formatDateTime(t.at)}>
                    {timeAgo(t.at)}
                  </span>
                </div>
                {t.body && (
                  <p className={cn("mt-1.5 whitespace-pre-line rounded-xl px-3.5 py-2.5 text-sm", t.fromSchool ? "bg-primary/[0.07]" : "bg-muted/70")}>
                    {t.body}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>

        {open && !anything && (
          <Note tone="info">
            {r.kind === "profile"
              ? "Approving a correction changes the student's record, so someone who can edit students approves it."
              : "This request is with someone else to answer."}
          </Note>
        )}
        {open && r.kind === "profile" && !r.can.approve && r.can.reject && (
          <Note tone="info">
            Approving a correction changes the student&apos;s record, so someone who can edit students approves it. You can still reply or reject it.
          </Note>
        )}
      </div>

      {open && anything && (
        <div className="space-y-3 border-t bg-muted/20 px-6 py-4">
          {r.kind === "meeting" && r.can.approve && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Meeting day">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Time">
                <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} step={900} />
              </Field>
            </div>
          )}
          {r.kind === "profile" && r.can.approve && r.field && r.field !== "other" && (
            <Field label={`${CORRECTION_FIELD_LABEL[r.field]} to put on the record`} hint="Fix a slip in what the parent wrote before approving.">
              <Input type={r.field === "dateOfBirth" ? "date" : "text"} value={shownValue} onChange={(e) => setValue(e.target.value)} />
            </Field>
          )}
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            className="min-h-0 bg-card"
            aria-label="Message to the parent"
            placeholder={r.kind === "query" ? `Your answer to ${first}'s parent` : `A note for ${first}'s parent (they read it in the app)`}
          />
          {problem && <Note tone="danger">{problem}</Note>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {r.can.comment && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void send("comment")}
                loading={busy === "comment"}
                disabled={!!busy && busy !== "comment"}
                className="mr-auto"
              >
                <Send /> Send reply
              </Button>
            )}
            {r.can.review && (
              <Button variant="outline" size="sm" onClick={() => void send("review")} loading={busy === "review"} disabled={!!busy && busy !== "review"}>
                In review
              </Button>
            )}
            {r.can.reject && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void send("reject")}
                loading={busy === "reject"}
                disabled={!!busy && busy !== "reject"}
                className="text-danger"
              >
                <X /> Reject
              </Button>
            )}
            {r.can.resolve && (
              <Button size="sm" onClick={() => void send("resolve")} loading={busy === "resolve"} disabled={!!busy && busy !== "resolve"}>
                <Check /> {r.kind === "query" ? "Answer and close" : "Mark done"}
              </Button>
            )}
            {r.can.approve && (
              <Button size="sm" onClick={() => void send("approve")} loading={busy === "approve"} disabled={!!busy && busy !== "approve"}>
                <Check /> {r.kind === "leave" ? "Approve leave" : r.kind === "meeting" ? "Fix the meeting" : "Approve and correct"}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ settings */

function SettingsDialog({ settings, onClose, onSaved }: { settings: RequestSettings; onClose: () => void; onSaved: (s: RequestSettings) => void }) {
  const [kinds, setKinds] = React.useState<RequestKind[]>(settings.kinds);
  const [remind, setRemind] = React.useState<string>(settings.remindAfterHours ? String(settings.remindAfterHours) : "");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const toggle = (k: RequestKind, on: boolean) => setKinds((ks) => (on ? [...ks, k] : ks.filter((x) => x !== k)));
  const save = async () => {
    if (!kinds.length) return setProblem("Keep at least one kind of request.");
    setBusy(true);
    setProblem(null);
    try {
      const s = await api.put<RequestSettings>("/requests/settings", { kinds, remindAfterHours: remind ? Number(remind) : null });
      onSaved(s);
      toast.success("Request settings saved");
      onClose();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Parent requests</DialogTitle>
          <DialogDescription>What parents can ask for in the app, and when a request left waiting reminds whoever handles it.</DialogDescription>
        </DialogHeader>
        <fieldset className="mt-2 space-y-1">
          <legend className="mb-2 text-sm font-medium">Parents can ask for</legend>
          {REQUEST_KINDS.map((k) => (
            <label key={k} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
              <Checkbox checked={kinds.includes(k)} onCheckedChange={(v) => toggle(k, v === true)} aria-label={REQUEST_KIND_INFO[k].label} className="mt-0.5" />
              <span className="text-sm">
                <span className="font-medium">{REQUEST_KIND_INFO[k].label}</span>
                <span className="block text-muted-foreground">
                  {REQUEST_KIND_INFO[k].hint}. Goes to {REQUEST_KIND_INFO[k].route === "office" ? "the office" : "the class teacher"}.
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label="Remind whoever handles a request" className="mt-3">
          <Select value={remind} onChange={(e) => setRemind(e.target.value)}>
            <option value="">Never</option>
            {REMIND_HOURS.map((h) => (
              <option key={h} value={h}>
                When it has waited {h % 24 === 0 ? pluralize(h / 24, "day") : `${h} hours`}
              </option>
            ))}
          </Select>
        </Field>
        {problem && <Note tone="danger">{problem}</Note>}
        <DialogFooter className="mt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
