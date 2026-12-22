"use client";
import * as React from "react";
import {
  BLOOD_GROUPS,
  CATEGORIES,
  GENDER_LABEL,
  SetStudentStatus,
  UpdateStudent,
  leaverDaysLabel,
  todayIn,
  type Gender,
  type LeaverSettings,
  type StudentDetail,
} from "@erp/contracts";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { apiFieldErrors, check, orNull, type FieldErrors } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { SectionSelect, type SectionOption } from "./shared";

/** The child's details (not the class or the parents, which have their own steps). */
export function EditStudentDialog({
  open,
  onOpenChange,
  s,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  s: StudentDetail;
  onSaved: (s: StudentDetail) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">{open && <EditForm s={s} onSaved={onSaved} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function EditForm({ s, onSaved, onClose }: { s: StudentDetail; onSaved: (s: StudentDetail) => void; onClose: () => void }) {
  const [d, setD] = React.useState({
    name: s.name,
    admissionNo: s.admissionNo,
    gender: (s.gender ?? "") as Gender | "",
    dateOfBirth: s.dateOfBirth ?? "",
    admissionDate: s.admissionDate ?? "",
    bloodGroup: s.bloodGroup ?? "",
    category: s.category ?? "",
    religion: s.religion ?? "",
    motherTongue: s.motherTongue ?? "",
    previousSchool: s.previousSchool ?? "",
    address: s.address ?? "",
  });
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof d, v: string) => setD((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const body = {
      name: d.name,
      admissionNo: d.admissionNo,
      gender: d.gender || null,
      dateOfBirth: orNull(d.dateOfBirth),
      admissionDate: orNull(d.admissionDate),
      bloodGroup: d.bloodGroup || null,
      category: orNull(d.category),
      religion: orNull(d.religion),
      motherTongue: orNull(d.motherTongue),
      previousSchool: orNull(d.previousSchool),
      address: orNull(d.address),
    };
    const v = check(UpdateStudent, body);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    try {
      onSaved(await api.patch<StudentDetail>(`/students/${s.id}`, body));
      toast.success("Details saved");
      onClose();
    } catch (err) {
      setErrors(apiFieldErrors(err) ?? {});
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Edit {s.name}&apos;s details</DialogTitle>
        <DialogDescription>Every change is kept in the audit log with what it was before.</DialogDescription>
      </DialogHeader>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Full name" required error={errors.name}>
          <Input value={d.name} onChange={(e) => set("name", e.target.value)} maxLength={80} aria-label="Full name" />
        </Field>
        <Field label="Admission number" required error={errors.admissionNo}>
          <Input value={d.admissionNo} onChange={(e) => set("admissionNo", e.target.value.toUpperCase())} maxLength={30} aria-label="Admission number" />
        </Field>
        <Field label="Gender">
          <Select value={d.gender} onChange={(e) => set("gender", e.target.value)} aria-label="Gender">
            <option value="">Not given</option>
            {(Object.keys(GENDER_LABEL) as Gender[]).map((g) => (
              <option key={g} value={g}>
                {GENDER_LABEL[g]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date of birth" error={errors.dateOfBirth}>
          <Input type="date" value={d.dateOfBirth} max={todayIn()} onChange={(e) => set("dateOfBirth", e.target.value)} aria-label="Date of birth" />
        </Field>
        <Field label="Admission date" error={errors.admissionDate}>
          <Input type="date" value={d.admissionDate} onChange={(e) => set("admissionDate", e.target.value)} aria-label="Admission date" />
        </Field>
        <Field label="Blood group">
          <Select value={d.bloodGroup} onChange={(e) => set("bloodGroup", e.target.value)} aria-label="Blood group">
            <option value="">Not known</option>
            {BLOOD_GROUPS.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </Select>
        </Field>
        <Field label="Category">
          <Select value={d.category} onChange={(e) => set("category", e.target.value)} aria-label="Category">
            <option value="">Not given</option>
            {[...new Set([...CATEGORIES, ...(d.category ? [d.category] : [])])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Religion">
          <Input value={d.religion} onChange={(e) => set("religion", e.target.value)} maxLength={30} aria-label="Religion" />
        </Field>
        <Field label="Mother tongue">
          <Input value={d.motherTongue} onChange={(e) => set("motherTongue", e.target.value)} maxLength={30} aria-label="Mother tongue" />
        </Field>
        <Field label="Previous school">
          <Input value={d.previousSchool} onChange={(e) => set("previousSchool", e.target.value)} maxLength={120} aria-label="Previous school" />
        </Field>
        <Field label="Home address" className="sm:col-span-2">
          <Textarea value={d.address} onChange={(e) => set("address", e.target.value)} rows={2} maxLength={300} className="min-h-0" aria-label="Home address" />
        </Field>
      </div>
      {error && (
        <Note tone="danger" className="mt-4">
          {error}
        </Note>
      )}
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Save details
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Move to another section of this year, with the next roll number there unless one is given. */
export function MoveStudentDialog({
  open,
  onOpenChange,
  s,
  sections,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  s: StudentDetail;
  sections: SectionOption[];
  onSaved: (s: StudentDetail) => void;
}) {
  const [sectionId, setSectionId] = React.useState("");
  const [rollNo, setRollNo] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSectionId("");
      setRollNo("");
      setError(null);
    }
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await api.put<StudentDetail>(`/students/${s.id}/section`, { sectionId, rollNo: rollNo ? Number(rollNo) : null });
      onSaved(out);
      toast.success(`${s.name} moved to ${out.classLabel}`);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move {s.name}</DialogTitle>
          <DialogDescription>
            Now in {s.classLabel ?? "no section"}
            {s.rollNo ? `, roll ${s.rollNo}` : ""}. Marks and attendance already recorded stay with the student.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
          <Field label="New section">
            <SectionSelect sections={sections} value={sectionId} onChange={setSectionId} exclude={s.sectionId ?? undefined} aria-label="New section" />
          </Field>
          <Field label="Roll number">
            <Input
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value.replace(/\D/g, "").slice(0, 3))}
              inputMode="numeric"
              placeholder="Next"
              aria-label="Roll number"
            />
          </Field>
        </div>
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!sectionId}>
            Move student
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Mark as left (with the day and the reason), or admit again. */
export function StatusDialog({
  open,
  onOpenChange,
  s,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  s: StudentDetail;
  onSaved: (s: StudentDetail) => void;
}) {
  const leaving = s.status === "active";
  const { can } = useSession();
  // how long the parents keep past records, from the Parents page setting
  const keepDays = useApi<LeaverSettings>(open && leaving && can("guardians.view") ? "/parents/leavers" : null).data?.days;
  const [leftOn, setLeftOn] = React.useState(todayIn());
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setLeftOn(todayIn());
      setReason("");
      setError(null);
    }
  }

  const save = async () => {
    const body = leaving ? { status: "left", leftOn, reason } : { status: "active" };
    const v = check(SetStudentStatus, body);
    if (!v.ok) return setError(Object.values(v.errors)[0] ?? null);
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.put<StudentDetail>(`/students/${s.id}/status`, body));
      toast.success(leaving ? `${s.name} marked as left` : `${s.name} is studying again`);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{leaving ? `${s.name} is leaving` : `Admit ${s.name} again`}</DialogTitle>
          <DialogDescription>
            {leaving
              ? `They leave this year's registers and lists. ${
                  keepDays === 0
                    ? "Parents with no other child here lose access to the app."
                    : `Their parents can still see past records in the app for ${keepDays ? leaverDaysLabel(keepDays) : "the time set on the Parents page"}, then lose it unless another child of theirs studies here.`
                } Use a transfer certificate instead if the family asks for one.`
              : `Back in ${s.classLabel ?? "their section"} with the same admission number. Parents get access to the app again.`}
          </DialogDescription>
        </DialogHeader>
        {leaving && (
          <div className="grid gap-4">
            <Field label="Last day">
              <Input type="date" value={leftOn} max={todayIn()} onChange={(e) => setLeftOn(e.target.value)} aria-label="Last day" />
            </Field>
            <Field label="Why they left" required>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                maxLength={200}
                className="min-h-0"
                placeholder="e.g. Family moved to Pune"
                aria-label="Why they left"
              />
            </Field>
          </div>
        )}
        {error && <Note tone="danger">{error}</Note>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={leaving ? "destructive" : "default"} onClick={() => void save()} loading={busy}>
            {leaving ? "Mark as left" : "Admit again"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
