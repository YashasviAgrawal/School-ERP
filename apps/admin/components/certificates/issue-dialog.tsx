"use client";
import * as React from "react";
import { BadgeCheck, FileBadge, LogOut, ScrollText } from "lucide-react";
import { BONAFIDE_PURPOSES, CERTIFICATE_LABEL, CONDUCT, IssueCertificate, todayIn, type CertificateKind, type CertificateView } from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { check, orNull, type FieldErrors } from "@/lib/forms";
import { Note } from "../bits";
import { StudentPicker, type PickedStudent } from "../students/student-picker";

const KINDS: { kind: CertificateKind; icon: typeof FileBadge; hint: string }[] = [
  { kind: "bonafide", icon: BadgeCheck, hint: "The child studies here: for a passport, bank, scholarship." },
  { kind: "character", icon: ScrollText, hint: "Conduct while at the school, often with a TC." },
  { kind: "transfer", icon: LogOut, hint: "The child is leaving. Marks them as left." },
];

type Draft = {
  purpose: string;
  conduct: (typeof CONDUCT)[number];
  remarks: string;
  leftOn: string;
  reason: string;
  appliedOn: string;
  promotion: "yes" | "no" | "na";
};

/** A parent's certificate request the certificate is issued for: issuing resolves it, and the parent downloads the certificate in the app. */
export type ForRequest = { id: string; kind: CertificateKind | null; details: string; raisedBy: string };

/** Pick the student and the kind, fill in what that certificate says, and issue it: the PDF follows in a moment. */
export function IssueCertificateDialog({
  open,
  onOpenChange,
  student: initial,
  request,
  onIssued,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  student?: PickedStudent | null;
  request?: ForRequest | null;
  onIssued: (c: CertificateView) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {open && <IssueForm initial={initial ?? null} request={request ?? null} onIssued={onIssued} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function IssueForm({
  initial,
  request,
  onIssued,
  onClose,
}: {
  initial: PickedStudent | null;
  request: ForRequest | null;
  onIssued: (c: CertificateView) => void;
  onClose: () => void;
}) {
  const [student, setStudent] = React.useState<PickedStudent | null>(initial);
  const [kind, setKind] = React.useState<CertificateKind>(request?.kind ?? "bonafide");
  // what the parent wrote fills in the purpose (or a TC's reason) when it fits
  const asked = request?.details.trim() ?? "";
  const [d, setD] = React.useState<Draft>({
    purpose: asked.length >= 2 && asked.length <= 120 ? asked : "",
    conduct: "Good",
    remarks: "",
    leftOn: todayIn(),
    reason: asked.length >= 2 && asked.length <= 200 ? asked : "",
    appliedOn: "",
    promotion: "na",
  });
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const studying = !student || student.status === "active";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const requestId = request?.id;
    const body =
      kind === "bonafide"
        ? { kind, studentId: student?.id ?? "", requestId, purpose: d.purpose }
        : kind === "character"
          ? { kind, studentId: student?.id ?? "", requestId, conduct: d.conduct, purpose: orNull(d.purpose), remarks: orNull(d.remarks) }
          : {
              kind,
              studentId: student?.id ?? "",
              requestId,
              leftOn: d.leftOn,
              reason: d.reason,
              appliedOn: orNull(d.appliedOn),
              conduct: d.conduct,
              promotion: d.promotion,
              remarks: orNull(d.remarks),
            };
    const v = check(IssueCertificate, body);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    try {
      const c = await api.post<CertificateView>("/certificates", body);
      toast.success(
        `${c.number} issued. The PDF is being made.`,
        request ? { description: `The request is resolved. ${request.raisedBy} can download it in the app in a moment.` } : undefined,
      );
      onIssued(c);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Issue a certificate</DialogTitle>
        <DialogDescription>
          Numbered in its own series for the year. An issued certificate isn&apos;t edited: a wrong one is cancelled and issued again.
        </DialogDescription>
      </DialogHeader>

      <div className="mt-5 space-y-5">
        {request && (
          <Note tone="info">
            For {request.raisedBy}&apos;s request{asked ? <>: &ldquo;{asked}&rdquo;</> : null}. Issuing it resolves the request, and the certificate is in their
            app as soon as the PDF is made.
          </Note>
        )}
        <Field label="Student" error={errors.studentId}>
          {request && student ? (
            <div className="flex items-center gap-3 rounded-xl border bg-muted/30 p-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{student.name}</div>
                <div className="truncate text-xs text-muted-foreground">{[student.classLabel, student.admissionNo].filter(Boolean).join(" · ")}</div>
              </div>
              <span className="text-xs text-muted-foreground">On the request</span>
            </div>
          ) : (
            <StudentPicker value={student} onChange={setStudent} status="all" autoFocus={!initial} />
          )}
        </Field>

        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Certificate">
          {KINDS.map(({ kind: k, icon: Icon, hint }) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                kind === k ? "border-primary-ink bg-primary/5 ring-4 ring-primary-ink/10" : "hover:border-foreground/20",
              )}
            >
              <Icon className={cn("size-5", kind === k ? "text-primary-ink" : "text-muted-foreground")} />
              <div className="mt-2 text-sm font-medium">{CERTIFICATE_LABEL[k].replace(" certificate", "")}</div>
              <div className="mt-0.5 text-xs leading-snug text-muted-foreground">{hint}</div>
            </button>
          ))}
        </div>

        {kind === "bonafide" && (
          <Field label="For" required error={errors.purpose}>
            <div className="space-y-2">
              <Input
                value={d.purpose}
                onChange={(e) => set("purpose", e.target.value)}
                placeholder="What the family needs it for"
                maxLength={120}
                aria-label="Purpose"
              />
              <div className="flex flex-wrap gap-1.5">
                {BONAFIDE_PURPOSES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set("purpose", p)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs transition",
                      d.purpose === p ? "border-primary-ink bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </Field>
        )}

        {kind === "character" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Conduct" required>
              <Select value={d.conduct} onChange={(e) => set("conduct", e.target.value as Draft["conduct"])} aria-label="Conduct">
                {CONDUCT.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="For" hint="Optional" error={errors.purpose}>
              <Input
                value={d.purpose}
                onChange={(e) => set("purpose", e.target.value)}
                maxLength={120}
                placeholder="e.g. College admission"
                aria-label="Purpose"
              />
            </Field>
            <Field label="Remarks" hint="Optional" className="sm:col-span-2" error={errors.remarks}>
              <Textarea value={d.remarks} onChange={(e) => set("remarks", e.target.value)} rows={2} maxLength={300} className="min-h-0" aria-label="Remarks" />
            </Field>
          </div>
        )}

        {kind === "transfer" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Last day at school" required error={errors.leftOn}>
              <Input type="date" value={d.leftOn} max={todayIn()} onChange={(e) => set("leftOn", e.target.value)} aria-label="Last day at school" />
            </Field>
            <Field label="Applied on" hint="Optional" error={errors.appliedOn}>
              <Input type="date" value={d.appliedOn} max={todayIn()} onChange={(e) => set("appliedOn", e.target.value)} aria-label="Applied on" />
            </Field>
            <Field label="Reason for leaving" required className="sm:col-span-2" error={errors.reason}>
              <Input
                value={d.reason}
                onChange={(e) => set("reason", e.target.value)}
                maxLength={200}
                placeholder="e.g. Parent's transfer to Pune"
                aria-label="Reason for leaving"
              />
            </Field>
            <Field label="Conduct" required>
              <Select value={d.conduct} onChange={(e) => set("conduct", e.target.value as Draft["conduct"])} aria-label="Conduct">
                {CONDUCT.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Qualified for promotion">
              <Select value={d.promotion} onChange={(e) => set("promotion", e.target.value as Draft["promotion"])} aria-label="Qualified for promotion">
                <option value="na">Not applicable (left mid-year)</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </Select>
            </Field>
            <Field label="Remarks" hint="Optional" className="sm:col-span-2" error={errors.remarks}>
              <Textarea value={d.remarks} onChange={(e) => set("remarks", e.target.value)} rows={2} maxLength={300} className="min-h-0" aria-label="Remarks" />
            </Field>
            <Note tone="warning" className="sm:col-span-2">
              {student?.name ?? "The student"} is marked as left from the last day, and drops off next year&apos;s lists. Parents with no other child here lose
              access to the app.
            </Note>
          </div>
        )}

        {kind === "bonafide" && !studying && <Note tone="warning">A bonafide certificate is only for a student who studies here now.</Note>}
        {error && <Note tone="danger">{error}</Note>}
      </div>

      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} disabled={!student}>
          <FileBadge /> Issue {CERTIFICATE_LABEL[kind].toLowerCase()}
        </Button>
      </DialogFooter>
    </form>
  );
}
