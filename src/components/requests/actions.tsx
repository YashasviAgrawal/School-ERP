"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, CircleAlert, CircleCheck, CircleX, Eye, SendHorizontal, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { decideRequestAction, familyReplyAction, schoolReplyAction, startReviewAction, withdrawRequestAction } from "@/server/modules/requests/actions";
import { fieldLabel } from "@/components/requests/styles";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

type Decision = "approve" | "reject" | "resolve";
type Kind = "leave" | "profile_correction" | "certificate" | "meeting" | "query";

const QUICK_NOTES: Record<Kind, Partial<Record<Decision, string[]>>> = {
  leave: { approve: ["Get well soon.", "Noted. Enjoy the function.", "Please share the medical certificate on return."], reject: ["Exams are on those days.", "Please meet me before applying for long leave."] },
  profile_correction: { approve: ["Updated in the school records."], reject: ["Please bring the birth certificate to the office.", "This needs a document. Please visit the office."] },
  certificate: { approve: ["Ready for collection at the office from tomorrow.", "Ready. Collect it from the office between 9 and 12."], reject: ["Fees for the term need to be cleared first."] },
  meeting: { approve: ["Tomorrow after school, in the classroom.", "Saturday at 10 am in the staff room."], reject: ["Let's talk at the PTM next week."] },
  query: { resolve: [] },
};

/**
 * The handler's controls: mark in review, approve / reject / resolve with a note
 * (corrections can be tidied before they're saved), and reply.
 */
export function HandlerPanel({
  surface,
  id,
  kind,
  can,
  changes,
  childName,
}: {
  surface: "admin" | "teacher";
  id: string;
  kind: Kind;
  can: { review: boolean; decide: Decision[]; reply: boolean };
  changes?: { field: string; to: string }[];
  childName: string;
}) {
  const router = useRouter();
  const [mode, setMode] = React.useState<Decision | null>(null);
  const [note, setNote] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries((changes ?? []).map((c) => [c.field, c.to])));
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const [reviewing, startReview] = React.useTransition();

  if (!can.decide.length && !can.reply) return null;

  const decide = (decision: Decision) =>
    start(async () => {
      setError(null);
      const res = await decideRequestAction(surface, id, {
        decision,
        note: note.trim() || null,
        changes: kind === "profile_correction" && decision === "approve" ? Object.entries(values).map(([field, to]) => ({ field, to })) : null,
      });
      if (!res.ok) return setError(res.error.message);
      toast.success(decision === "approve" ? "Approved" : decision === "reject" ? "Rejected" : "Marked resolved", {
        description:
          decision === "approve" && kind === "leave"
            ? `Attendance shows Leave for ${childName} on those days. The parents have been told.`
            : decision === "approve" && kind === "profile_correction"
              ? `${childName}'s profile is updated. The parents have been told.`
              : "The parents have been told.",
      });
      setMode(null);
      setNote("");
      router.refresh();
    });

  const needsNote = mode === "reject" || mode === "resolve";
  const meta = {
    approve: { label: kind === "meeting" ? "Agree to meet" : "Approve", icon: CircleCheck, cls: "bg-success text-white hover:bg-success/90" },
    reject: { label: kind === "meeting" ? "Decline" : "Reject", icon: CircleX, cls: "" },
    resolve: { label: "Answer and close", icon: Check, cls: "" },
  } as const;

  return (
    <div className="space-y-3">
      {can.decide.length > 0 && !mode && (
        <div className="flex flex-wrap gap-2">
          {can.decide.map((d) => {
            const m = meta[d];
            return (
              <Button key={d} variant={d === "reject" ? "outline" : "default"} className={cn("h-11 flex-1", m.cls, d === "reject" && "text-danger hover:text-danger")} onClick={() => setMode(d)}>
                <m.icon /> {m.label}
              </Button>
            );
          })}
          {can.review && (
            <Button
              variant="ghost"
              className="h-11"
              loading={reviewing}
              onClick={() =>
                startReview(async () => {
                  const res = await startReviewAction(surface, id);
                  if (!res.ok) return void toast.error(res.error.message);
                  toast.success("Marked in review", { description: "The parents can see you're on it." });
                  router.refresh();
                })
              }
            >
              <Eye /> Mark in review
            </Button>
          )}
        </div>
      )}

      {mode && (
        <div className={cn("space-y-3 rounded-2xl border p-4", mode === "reject" ? "border-danger/30 bg-danger-soft/30" : "border-success/30 bg-success-soft/30")}>
          <p className="text-sm font-semibold">
            {mode === "approve" ? meta.approve.label : mode === "reject" ? `${meta.reject.label}: tell the parents why` : "Your answer to the parents"}
          </p>
          {mode === "approve" && kind === "profile_correction" && changes?.length ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Check the new values. You can tidy them before they&apos;re saved to the profile.</p>
              {changes.map((c) => (
                <label key={c.field} className="grid grid-cols-[110px_1fr] items-center gap-3 text-sm">
                  <span className="text-muted-foreground">{fieldLabel(c.field)}</span>
                  <Input value={values[c.field] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [c.field]: e.target.value }))} type={c.field === "dateOfBirth" ? "date" : "text"} />
                </label>
              ))}
            </div>
          ) : null}
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder={mode === "approve" ? "A note for the parents (optional)" : mode === "reject" ? "e.g. Unit tests are on those days. Please meet me." : "Write your answer"}
            autoFocus
          />
          {(QUICK_NOTES[kind][mode] ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {QUICK_NOTES[kind][mode]!.map((q) => (
                <button key={q} type="button" onClick={() => setNote(q)} className="rounded-full border bg-card px-2.5 py-1 text-xs transition hover:bg-muted active:scale-95">
                  {q}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => (setMode(null), setError(null))} disabled={pending}>
              Back
            </Button>
            <Button
              className={cn("flex-1", mode === "approve" && meta.approve.cls)}
              variant={mode === "reject" ? "destructive" : "default"}
              loading={pending}
              disabled={needsNote && note.trim().length < 2}
              onClick={() => decide(mode)}
            >
              {mode === "approve" ? meta.approve.label : mode === "reject" ? meta.reject.label : "Send answer"}
            </Button>
          </div>
        </div>
      )}

      {can.reply && !mode && <ReplyBox who={{ kind: "school", surface }} id={id} placeholder={kind === "query" ? "Ask for more details, or answer with the button above" : "Ask the parents something"} />}
    </div>
  );
}

/** A reply in the thread, from either side. */
export function ReplyBox({ who, id, placeholder }: { who: { kind: "school"; surface: "admin" | "teacher" } | { kind: "family"; studentId: string }; id: string; placeholder?: string }) {
  const t = useT();
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [pending, start] = React.useTransition();
  const send = () =>
    start(async () => {
      const res = who.kind === "school" ? await schoolReplyAction(who.surface, id, text) : await familyReplyAction(who.studentId, id, text);
      if (!res.ok) return void toast.error(res.error.message);
      setText("");
      router.refresh();
    });
  return (
    <div className="flex items-end gap-2 rounded-2xl border bg-card p-1.5 pl-3 shadow-soft focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) send();
        }}
        rows={1}
        maxLength={2000}
        placeholder={placeholder ?? t.requests.writeReply}
        aria-label={t.requests.reply}
        className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] outline-none [field-sizing:content] placeholder:text-muted-foreground/70"
      />
      <Button size="icon" className="size-10 shrink-0 rounded-xl" onClick={send} loading={pending} disabled={!text.trim()} aria-label={t.requests.sendReply}>
        <SendHorizontal />
      </Button>
    </div>
  );
}

/** The parent takes back a request that hasn't been decided. */
export function WithdrawRequest({ studentId, id }: { studentId: string; id: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="ghost" className="w-full text-muted-foreground" onClick={() => setOpen(true)}>
        <Undo2 /> {t.requests.withdrawThis}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t.requests.withdrawTitle}
        description={t.requests.withdrawText}
        confirmLabel={t.common.withdraw}
        tone="danger"
        onConfirm={async () => {
          const res = await withdrawRequestAction(studentId, id);
          if (res.ok) {
            toast.success(t.requests.withdrawn);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}
