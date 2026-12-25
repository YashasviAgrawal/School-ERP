"use client";
import * as React from "react";
import Link from "next/link";
import { Check, Download, FileArchive, Inbox, Loader2, PenLine, Plus, ShieldCheck, Trash2, UserRound, Users, X } from "lucide-react";
import {
  DATA_REQUEST_KINDS,
  NewDataRequest,
  type DataRequestKind,
  type DataRequestView,
  type ErasePreview,
  type PrivacySummary,
  type StudentDetail,
} from "@erp/contracts";
import {
  Avatar,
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
  Progress,
  Skeleton,
  StatCard,
  Textarea,
  cn,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime, timeAgo } from "@/lib/format";
import { check } from "@/lib/forms";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, ListSkeleton, RequirePermission } from "../page-state";
import { StudentPicker, type PickedStudent } from "../students/student-picker";
import { KindBadge, PrivacyTabs, RequestStatusBadge } from "./shared";

export function PrivacyRequestsPage() {
  return (
    <RequirePermission permission="privacy.manage">
      <Requests />
    </RequirePermission>
  );
}

type Filter = "open" | "closed" | "all";
type Answering = { kind: "answer" | "decline"; r: DataRequestView };
type Doing = Answering | { kind: "erase"; r: DataRequestView } | { kind: "record" } | null;

/** Open a short-lived download link (the tab opens first, so the browser doesn't take it for a pop-up). */
async function download(id: string) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await api.get<{ url: string }>(`/privacy/requests/${id}/file`);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

function Requests() {
  const summary = useApi<PrivacySummary>("/privacy");
  const [filter, setFilter] = React.useState<Filter>("open");
  const list = useApi<DataRequestView[]>("/privacy/requests", { status: filter });
  const [doing, setDoing] = React.useState<Doing>(null);
  const [copying, setCopying] = React.useState<string | null>(null);

  const { reload: reloadList } = list;
  const { reload: reloadSummary } = summary;
  const changed = React.useCallback(() => {
    reloadList();
    reloadSummary();
  }, [reloadList, reloadSummary]);

  // a copy being made: look again every few seconds until it is ready
  const working = list.data?.some((r) => r.status === "working");
  React.useEffect(() => {
    if (!working) return;
    const t = setInterval(reloadList, 3000);
    return () => clearInterval(t);
  }, [working, reloadList]);

  const makeCopy = async (r: DataRequestView) => {
    setCopying(r.id);
    try {
      await api.post(`/privacy/requests/${r.id}/copy`, {});
      toast.success(`Making the copy of ${r.student.name}'s data`, { description: "The family is told in the app when it is ready." });
      changed();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCopying(null);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader
        eyebrow="Settings"
        title="Privacy"
        description="What parents have agreed to, what families have asked about their data, and who has opened a child's record."
        actions={
          <Button onClick={() => setDoing({ kind: "record" })}>
            <Plus /> Record a request
          </Button>
        }
      />
      <PrivacyTabs />

      <Summary data={summary.data} error={summary.error} />

      <div className="mb-4 mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Families&apos; requests</h2>
        <div className="inline-flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Which requests">
          {(
            [
              ["open", "Waiting"],
              ["closed", "Answered"],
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
      </div>

      {list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <ListSkeleton rows={3} />
      ) : list.data.length === 0 ? (
        <Card>
          <EmptyState
            icon={filter === "open" ? ShieldCheck : Inbox}
            title={filter === "open" ? "Nothing waiting" : "No answered requests yet"}
            description={
              filter === "open"
                ? "When a parent asks for a copy of their child's data, a correction or deletion, it appears here. Parents ask from Account, then Privacy, in the app; you can also record a request made at the office."
                : "Requests you answer stay here, with what the family was told."
            }
          />
        </Card>
      ) : (
        <Card className={cn("overflow-hidden transition-opacity", list.loading && "opacity-60")}>
          <ul className="divide-y">
            {list.data.map((r) => (
              <RequestRow
                key={r.id}
                r={r}
                copying={copying === r.id}
                onCopy={() => void makeCopy(r)}
                onAnswer={() => setDoing({ kind: "answer", r })}
                onDecline={() => setDoing({ kind: "decline", r })}
                onErase={() => setDoing({ kind: "erase", r })}
              />
            ))}
          </ul>
        </Card>
      )}

      <AnswerDialog doing={doing?.kind === "answer" || doing?.kind === "decline" ? doing : null} onClose={() => setDoing(null)} onDone={changed} />
      <EraseDialog r={doing?.kind === "erase" ? doing.r : null} onClose={() => setDoing(null)} onDone={changed} />
      <RecordDialog open={doing?.kind === "record"} onClose={() => setDoing(null)} onDone={changed} />
    </div>
  );
}

function Summary({ data, error }: { data?: PrivacySummary; error?: unknown }) {
  if (error && !data) return <ErrorState error={error} />;
  if (!data)
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    );
  const pct = data.parents ? Math.round((data.accepted / data.parents) * 100) : 0;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        label="Parents who accepted the notice"
        value={
          <>
            {data.accepted}
            <span className="text-base font-medium text-muted-foreground"> of {data.parents}</span>
          </>
        }
        icon={Users}
        tone="success"
      >
        <Progress value={pct} className="mt-3 h-1.5" indicatorClassName="bg-success" />
        <p className="mt-2 text-xs text-muted-foreground">Parents accept it the first time they open the app, and again when it changes.</p>
      </StatCard>
      <StatCard
        label="Requests waiting"
        value={data.open}
        icon={Inbox}
        tone={data.open ? "warning" : "primary"}
        hint={data.open ? "Families see in the app where each one stands." : "Nothing to answer right now."}
      />
      <StatCard
        label="Privacy contact"
        value={<span className="block truncate text-lg">{data.contact ? data.contact.name : "The school office"}</span>}
        icon={UserRound}
        tone="info"
        hint={
          <>
            Named in the notice, version {data.version}.{" "}
            <Link href="/privacy/notice" className="font-medium text-primary-ink hover:underline">
              Change
            </Link>
          </>
        }
      />
    </div>
  );
}

function RequestRow({
  r,
  copying,
  onCopy,
  onAnswer,
  onDecline,
  onErase,
}: {
  r: DataRequestView;
  copying: boolean;
  onCopy: () => void;
  onAnswer: () => void;
  onDecline: () => void;
  onErase: () => void;
}) {
  const open = r.status === "open";
  return (
    <li className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <KindBadge kind={r.kind} />
          {r.student.erased ? (
            <span className="font-semibold text-muted-foreground">{r.student.name}</span>
          ) : (
            <Link href={`/students/${r.student.id}`} className="font-semibold hover:underline">
              {r.student.name}
            </Link>
          )}
          <span className="text-sm text-muted-foreground">{r.student.admissionNo}</span>
          {r.student.status !== "active" && !r.student.erased && <span className="text-xs text-muted-foreground">(left)</span>}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {DATA_REQUEST_KINDS[r.kind].label}, asked by <span className="text-foreground">{r.requestedBy.name}</span>
          {r.requestedBy.phone && <> ({r.requestedBy.phone})</>} · <span title={formatDateTime(r.createdAt)}>{timeAgo(r.createdAt)}</span>
        </p>
        {r.details && <blockquote className="mt-2 border-l-2 pl-3 text-sm italic text-foreground/80">&ldquo;{r.details}&rdquo;</blockquote>}
        {r.reply && (
          <p className="mt-2 text-sm">
            <span className="text-muted-foreground">Told the family: </span>
            {r.reply}
            {r.handledBy && (
              <span className="text-muted-foreground">
                {" "}
                ({r.handledBy}
                {r.handledAt && `, ${formatDate(r.handledAt)}`})
              </span>
            )}
          </p>
        )}
        {r.kind === "copy" && r.status === "done" && (
          <p className="mt-2 text-sm text-muted-foreground">
            Made by {r.handledBy ?? "the school"}
            {r.handledAt && `, ${formatDate(r.handledAt)}`}.{" "}
            {r.copyReady && r.expiresAt ? `The family can download it until ${formatDate(r.expiresAt)}.` : "The download has been deleted."}
          </p>
        )}
        {r.error && open && (
          <Note tone="danger" className="mt-3">
            The copy couldn&apos;t be made: {r.error} Try again.
          </Note>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
        <RequestStatusBadge status={r.status} />
        {r.status === "working" && (
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Making the copy
          </span>
        )}
        {r.kind === "copy" && r.status === "done" && r.copyReady && (
          <Button variant="outline" size="sm" onClick={() => void download(r.id)} title={r.expiresAt ? `Until ${formatDate(r.expiresAt)}` : undefined}>
            <Download /> Download
          </Button>
        )}
        {open && (
          <>
            <Button variant="ghost" size="sm" onClick={onDecline}>
              Decline
            </Button>
            {r.kind === "copy" && (
              <Button size="sm" onClick={onCopy} loading={copying}>
                <FileArchive /> Make the copy
              </Button>
            )}
            {r.kind === "correct" && (
              <Button size="sm" onClick={onAnswer}>
                <Check /> Mark as corrected
              </Button>
            )}
            {r.kind === "erase" && (
              <Button size="sm" variant="destructive" onClick={onErase}>
                <Trash2 /> Review deletion
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** Tell the family a correction is made, or why the school won't do what they asked. */
function AnswerDialog({
  doing,
  onClose,
  onDone,
}: {
  doing: { kind: "answer" | "decline"; r: DataRequestView } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reply, setReply] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(doing);
  if (doing && doing !== shown) {
    setShown(doing);
    setReply("");
    setError(null);
  }
  const d = doing ?? shown;
  if (!d) return null;
  const declining = d.kind === "decline";

  const send = async () => {
    if (declining && !reply.trim()) return setError("Tell the family why, in a sentence they will read in the app.");
    setBusy(true);
    setError(null);
    try {
      await api.post(`/privacy/requests/${d.r.id}/answer`, { action: declining ? "decline" : "done", reply: reply.trim() || undefined });
      toast.success(declining ? "Request declined. The family has been told why." : "Marked as corrected. The family has been told.");
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!doing} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{declining ? "Decline the request" : `Correction for ${d.r.student.name}`}</DialogTitle>
          <DialogDescription>
            {declining
              ? `${d.r.requestedBy.name} asked for: ${DATA_REQUEST_KINDS[d.r.kind].label.toLowerCase()}. They see your reason in the app.`
              : `${d.r.requestedBy.name} asked for this to be put right. Change it on the student's record first, then tell them it's done.`}
          </DialogDescription>
        </DialogHeader>
        {d.r.details && <blockquote className="rounded-xl bg-muted/50 px-4 py-3 text-sm italic">&ldquo;{d.r.details}&rdquo;</blockquote>}
        {!declining && !d.r.student.erased && (
          <Link href={`/students/${d.r.student.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-ink hover:underline">
            <PenLine className="size-4" /> Open {d.r.student.name}&apos;s record
          </Link>
        )}
        <Field
          label={declining ? "Why" : "Message to the family"}
          required={declining}
          hint={declining ? undefined : "Leave empty to say: Corrected. Thank you for telling us."}
        >
          <Textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            maxLength={1000}
            className="min-h-0"
            aria-label={declining ? "Why" : "Message to the family"}
            placeholder={
              declining
                ? "e.g. The date of birth matches the birth certificate we hold. Please bring the corrected certificate to the office."
                : "e.g. We have corrected the spelling of Aarav's name."
            }
          />
        </Field>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={declining ? "destructive" : "default"} onClick={() => void send()} loading={busy}>
            {declining ? "Decline" : "Mark as corrected"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Deleting a child's details: what goes and what stays, then the admission number to confirm. */
function EraseDialog({ r, onClose, onDone }: { r: DataRequestView | null; onClose: () => void; onDone: () => void }) {
  const preview = useApi<ErasePreview>(r ? `/privacy/requests/${r.id}/erase` : null);
  const [typed, setTyped] = React.useState("");
  const [reply, setReply] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(r);
  if (r && r !== shown) {
    setShown(r);
    setTyped("");
    setReply("");
    setError(null);
  }
  const req = r ?? shown;
  if (!req) return null;
  const p = preview.data;
  const matches = typed.trim().toLowerCase() === req.student.admissionNo.toLowerCase();

  const erase = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/privacy/requests/${req.id}/erase`, { confirm: typed.trim(), reply: reply.trim() || undefined });
      toast.success(`${req.student.name}'s details have been deleted`, { description: "The family has been told." });
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!r} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Delete {req.student.name}&apos;s details</DialogTitle>
          <DialogDescription>
            {req.requestedBy.name} asked for this on {formatDate(req.createdAt)}. It can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>

        {preview.error && !p ? (
          <Note tone="danger">{errorMessage(preview.error)}</Note>
        ) : !p ? (
          <Skeleton className="h-40 rounded-xl" />
        ) : (
          <>
            {!p.allowed && (
              <Note tone="warning" title="Not yet">
                {p.reason}{" "}
                <Link href={`/students/${req.student.id}`} className="font-medium underline">
                  Open {req.student.name}&apos;s record
                </Link>
              </Note>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-danger/20 bg-danger-soft/40 p-4">
                <h3 className="mb-2 text-sm font-semibold">Deleted</h3>
                <ul className="space-y-1.5 text-sm">
                  {p.removes.map((t) => (
                    <li key={t} className="flex gap-2">
                      <X className="mt-0.5 size-4 shrink-0 text-danger" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border bg-muted/40 p-4">
                <h3 className="mb-2 text-sm font-semibold">Kept, as the law requires</h3>
                <ul className="space-y-1.5 text-sm">
                  {p.keeps.map((t) => (
                    <li key={t} className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-success" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            {p.allowed && (
              <div className="grid gap-4">
                <Field label="Message to the family" hint="Leave empty to say the details are deleted and receipts and the certificate register are kept.">
                  <Textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={2}
                    maxLength={1000}
                    className="min-h-0"
                    aria-label="Message to the family"
                  />
                </Field>
                <Field label={`Type the admission number, ${req.student.admissionNo}, to confirm`}>
                  <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" aria-label="Admission number to confirm" />
                </Field>
              </div>
            )}
          </>
        )}
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {p && !p.allowed ? "Close" : "Cancel"}
          </Button>
          {p?.allowed && (
            <Button variant="destructive" onClick={() => void erase()} loading={busy} disabled={!matches}>
              <Trash2 /> Delete details
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const KIND_HELP: Record<DataRequestKind, string> = {
  copy: "A ZIP of the child's records and files, for the family to download from the app.",
  correct: "Something on the record is wrong. Say what, and what it should be.",
  erase: "Once the child has left: the personal details are deleted, receipts are kept.",
};

/** A request made at the office, by phone or in writing, recorded for the family. */
function RecordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [student, setStudent] = React.useState<PickedStudent | null>(null);
  const [guardian, setGuardian] = React.useState<string | null>(null);
  const [kind, setKind] = React.useState<DataRequestKind>("copy");
  const [details, setDetails] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const detail = useApi<StudentDetail>(open && student ? `/students/${student.id}` : null);
  const guardians = detail.data?.id === student?.id ? (detail.data?.guardians ?? []) : [];

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStudent(null);
      setGuardian(null);
      setKind("copy");
      setDetails("");
      setError(null);
    }
  }
  // one parent: picked for you
  if (guardians.length === 1 && guardian !== guardians[0]!.userId) setGuardian(guardians[0]!.userId);

  const save = async () => {
    if (!student) return setError("Pick the student first.");
    if (!guardian) return setError("Pick the parent who asked.");
    const body = { studentId: student.id, kind, details: details.trim() || undefined };
    const v = check(NewDataRequest, body);
    if (!v.ok) return setError(Object.values(v.errors)[0] ?? null);
    setBusy(true);
    setError(null);
    try {
      await api.post("/privacy/requests", { ...body, guardianUserId: guardian });
      toast.success("Request recorded", { description: "The family sees it in the app, and is told when it's answered." });
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record a request</DialogTitle>
          <DialogDescription>For a family who asked at the office, by phone or in writing. It is answered here like one made in the app.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5">
          <Field label="Student">
            <StudentPicker
              value={student}
              onChange={(s) => {
                setStudent(s);
                setGuardian(null);
              }}
              status="all"
              autoFocus
            />
          </Field>

          {student && (
            <Field label="Who asked">
              {!detail.data && !detail.error ? (
                <Skeleton className="h-12 rounded-xl" />
              ) : guardians.length === 0 ? (
                <Note tone="warning">{student.name} has no parents on record. Add one on their profile first.</Note>
              ) : (
                <div className="grid gap-2" role="radiogroup" aria-label="Who asked">
                  {guardians.map((g) => (
                    <button
                      key={g.userId}
                      type="button"
                      role="radio"
                      aria-checked={guardian === g.userId}
                      onClick={() => setGuardian(g.userId)}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border p-3 text-left transition hover:bg-muted/50",
                        guardian === g.userId && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
                      )}
                    >
                      <Avatar name={g.name} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{g.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {g.relation === "father" ? "Father" : g.relation === "mother" ? "Mother" : "Guardian"}
                          {g.phone && ` · ${g.phone}`}
                        </div>
                      </div>
                      {guardian === g.userId && <Check className="size-4 text-primary-ink" />}
                    </button>
                  ))}
                </div>
              )}
            </Field>
          )}

          <Field label="What they asked for">
            <div className="grid gap-2" role="radiogroup" aria-label="What they asked for">
              {(Object.keys(DATA_REQUEST_KINDS) as DataRequestKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition hover:bg-muted/50",
                    kind === k && "border-primary-ink bg-primary/5 ring-1 ring-primary-ink",
                  )}
                >
                  <div className="text-sm font-medium">{DATA_REQUEST_KINDS[k].label}</div>
                  <div className="text-xs text-muted-foreground">{KIND_HELP[k]}</div>
                </button>
              ))}
            </div>
          </Field>

          <Field label="Details" required={kind === "correct"} hint={kind === "correct" ? undefined : "Optional"}>
            <Textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              rows={2}
              maxLength={1000}
              className="min-h-0"
              aria-label="Details"
              placeholder={kind === "correct" ? "e.g. Date of birth should be 12 March 2015, not 21 March" : "Anything the family said"}
            />
          </Field>
        </div>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Record the request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
