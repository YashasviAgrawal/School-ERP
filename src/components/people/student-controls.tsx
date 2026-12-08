"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightLeft, Camera, FileText, LogOut, MoreHorizontal, Pencil, Phone, Plus, RotateCcw, Smartphone, Star, Trash2, Upload, UserMinus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ChangeMobileDialog } from "./change-mobile-dialog";
import { MoveDialog, type SectionOption } from "./student-table";
import {
  addDocumentAction,
  confirmMobileChangeAction,
  linkGuardianAction,
  markLeftAction,
  readmitStudentAction,
  removeDocumentAction,
  removeGuardianAction,
  requestMobileChangeAction,
  setPrimaryGuardianAction,
  updateStudentAction,
  uploadStudentPhotoAction,
} from "@/server/core/people/actions";
import { fmtDate } from "@/lib/dates";
import { cn, prettyMobile } from "@/lib/utils";

const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const REL: Record<string, string> = { father: "Father", mother: "Mother", guardian: "Guardian" };

/* ------------------------------------------------------------------- photo */

export function StudentPhoto({ studentId, name, src, canEdit }: { studentId: string; name: string; src: string | null; canEdit: boolean }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, start] = React.useTransition();
  if (!canEdit) return <Avatar name={name} src={src} size={88} className="ring-4" />;
  return (
    <button type="button" onClick={() => input.current?.click()} className="group relative shrink-0 rounded-full" aria-label="Change photo">
      <Avatar name={name} src={src} size={88} className="ring-4" />
      <span className={cn("absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100", pending && "opacity-100")}>
        <Camera className="size-5" />
      </span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const form = new FormData();
          form.set("file", file);
          start(async () => {
            const res = await uploadStudentPhotoAction(studentId, form);
            if (!res.ok) return void toast.error(res.error.message);
            toast.success("Photo updated");
            router.refresh();
          });
          e.target.value = "";
        }}
      />
    </button>
  );
}

/* -------------------------------------------------------------------- edit */

export type StudentEditable = {
  id: string;
  firstName: string;
  lastName: string | null;
  gender: "male" | "female" | "other" | null;
  dateOfBirth: string | null;
  bloodGroup: string | null;
  admissionNo: string;
  admissionDate: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
};

export function EditStudentButton({ student }: { student: StudentEditable }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(student);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const set = (k: keyof StudentEditable) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((x) => ({ ...x, [k]: e.target.value || null }));
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setV(student);
          setError(null);
          setOpen(true);
        }}
      >
        <Pencil /> Edit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit details</DialogTitle>
            <DialogDescription>Changes are saved to the audit log with your name.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" required>
              <Input value={v.firstName ?? ""} onChange={set("firstName")} />
            </Field>
            <Field label="Last name">
              <Input value={v.lastName ?? ""} onChange={set("lastName")} />
            </Field>
            <Field label="Gender">
              <Select value={v.gender ?? ""} onChange={set("gender")}>
                <option value="">—</option>
                <option value="male">Boy</option>
                <option value="female">Girl</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <div className="grid grid-cols-[1fr_100px] gap-3">
              <Field label="Date of birth">
                <Input type="date" value={v.dateOfBirth ?? ""} onChange={set("dateOfBirth")} />
              </Field>
              <Field label="Blood">
                <Select value={v.bloodGroup ?? ""} onChange={set("bloodGroup")}>
                  <option value="">—</option>
                  {BLOOD.map((b) => (
                    <option key={b}>{b}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Admission no.">
              <Input value={v.admissionNo} onChange={(e) => setV((x) => ({ ...x, admissionNo: e.target.value }))} />
            </Field>
            <Field label="Admission date">
              <Input type="date" value={v.admissionDate ?? ""} onChange={set("admissionDate")} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input value={v.addressLine ?? ""} onChange={set("addressLine")} />
            </Field>
            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              <Field label="City">
                <Input value={v.city ?? ""} onChange={set("city")} />
              </Field>
              <Field label="State">
                <Input value={v.state ?? ""} onChange={set("state")} />
              </Field>
              <Field label="PIN">
                <Input inputMode="numeric" maxLength={6} value={v.pincode ?? ""} onChange={set("pincode")} />
              </Field>
            </div>
          </div>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const { id: _id, ...rest } = v;
                  void _id;
                  const res = await updateStudentAction(student.id, { ...rest, bloodGroup: (rest.bloodGroup || null) as never });
                  if (!res.ok) return void setError(res.error.message);
                  toast.success("Saved");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* -------------------------------------------------- move / leave / readmit */

export function StudentMenu({
  studentId,
  name,
  status,
  sections,
  currentSectionId,
  today,
  leaverDays,
}: {
  studentId: string;
  name: string;
  status: "active" | "left" | "alumni";
  sections: SectionOption[];
  currentSectionId: string | null;
  today: string;
  leaverDays: number;
}) {
  const router = useRouter();
  const [move, setMove] = React.useState(false);
  const [leave, setLeave] = React.useState(false);
  const [readmit, setReadmit] = React.useState(false);
  const [date, setDate] = React.useState(today);
  const [reason, setReason] = React.useState("");
  const first = name.split(" ")[0];
  return (
    <>
      {status === "active" && !currentSectionId && sections.length > 0 ? (
        <Button onClick={() => setMove(true)}>
          <ArrowRightLeft /> Place in a class
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {status === "active" ? (
            <>
              <DropdownMenuItem onSelect={() => setMove(true)} disabled={!sections.length}>
                <ArrowRightLeft /> {currentSectionId ? "Move to another section" : "Place in a class"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setLeave(true)} className="text-danger focus:text-danger">
                <LogOut /> Mark as left (TC)
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem onSelect={() => setReadmit(true)}>
              <RotateCcw /> Make active again
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <MoveDialog open={move} onOpenChange={setMove} studentIds={[studentId]} names={[name]} sections={sections} today={today} currentSectionId={currentSectionId} />

      <ConfirmDialog
        open={leave}
        onOpenChange={setLeave}
        tone="danger"
        title={`${first} is leaving the school`}
        description={`${first} is taken off the class register from this date. Parents keep read-only access to past records for ${leaverDays} days.`}
        confirmLabel="Mark as left"
        onConfirm={async () => {
          const res = await markLeftAction({ studentId, date, reason });
          if (res.ok) {
            toast.success(`${first} marked as left`);
            router.refresh();
          }
          return res;
        }}
      >
        <div className="grid gap-4">
          <Field label="Last day">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Reason" hint="Kept in the audit log, e.g. Family moved to Pune">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20" />
          </Field>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={readmit}
        onOpenChange={setReadmit}
        title={`Make ${first} active again?`}
        description="Use this if they were marked as left by mistake, or have come back. Parents get full access again. Then place them in a class."
        confirmLabel="Make active"
        onConfirm={async () => {
          const res = await readmitStudentAction(studentId);
          if (res.ok) {
            toast.success(`${first} is active again`);
            router.refresh();
          }
          return res;
        }}
      />
    </>
  );
}

/* --------------------------------------------------------------- guardians */

export type GuardianView = {
  linkId: string;
  userId: string;
  name: string;
  mobile: string | null;
  email: string | null;
  relation: "father" | "mother" | "guardian";
  occupation: string | null;
  isPrimary: boolean;
  active: boolean;
  accessUntil: string | null;
  lastSeenAt: Date | string | null;
};

export function GuardianCard({ g, canManage, canContact, studentName }: { g: GuardianView; canManage: boolean; canContact: boolean; studentName: string }) {
  const router = useRouter();
  const [remove, setRemove] = React.useState(false);
  const [mobile, setMobile] = React.useState(false);
  const pretty = prettyMobile(g.mobile);
  return (
    <div className={cn("relative rounded-2xl border bg-card p-4 shadow-soft", g.isPrimary && "border-primary/30")}>
      <div className="flex items-start gap-3">
        <Avatar name={g.name} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate font-semibold">{g.name}</p>
            {g.isPrimary && (
              <Badge tone="primary">
                <Star /> Main contact
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {REL[g.relation]}
            {g.occupation ? ` · ${g.occupation}` : ""}
          </p>
        </div>
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${g.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              {!g.isPrimary && g.active && (
                <DropdownMenuItem
                  onSelect={async () => {
                    const res = await setPrimaryGuardianAction(g.linkId);
                    if (!res.ok) return void toast.error(res.error.message);
                    toast.success(`${g.name} is now the main contact`);
                    router.refresh();
                  }}
                >
                  <Star /> Make main contact
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setMobile(true)}>
                <Smartphone /> Change mobile number
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setRemove(true)} className="text-danger focus:text-danger">
                <UserMinus /> Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="mt-4 grid gap-2 text-sm">
        {canContact && pretty ? (
          <a href={`tel:${g.mobile}`} className="flex items-center gap-2 tabular-nums hover:text-primary">
            <Phone className="size-4 text-muted-foreground" /> {pretty}
          </a>
        ) : (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Phone className="size-4" /> Hidden by the school’s privacy setting
          </p>
        )}
        <p className="flex items-center gap-2 text-muted-foreground">
          <span className={cn("ml-1 mr-1 size-2 rounded-full", g.lastSeenAt ? "bg-success" : "bg-muted-foreground/40")} />
          {g.lastSeenAt ? `On the app · last seen ${fmtDate(g.lastSeenAt as string, "dayMonth")}` : "Hasn't opened the app yet"}
        </p>
        {!g.active && g.accessUntil && <p className="rounded-lg bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">Read-only access until {fmtDate(g.accessUntil)}</p>}
      </div>

      <ConfirmDialog
        open={remove}
        onOpenChange={setRemove}
        tone="danger"
        title={`Remove ${g.name}?`}
        description={`They will no longer see ${studentName} in the app. Their login stays for any other children.`}
        confirmLabel="Remove"
        onConfirm={async () => {
          const res = await removeGuardianAction(g.linkId);
          if (res.ok) router.refresh();
          return res;
        }}
      />
      <ChangeMobileDialog
        open={mobile}
        onOpenChange={setMobile}
        personName={g.name}
        currentMobile={canContact ? pretty : null}
        request={(m) => requestMobileChangeAction("guardian", g.userId, m)}
        confirm={(m, code) => confirmMobileChangeAction("guardian", g.userId, m, code)}
      />
    </div>
  );
}

export function AddGuardianButton({ studentId, studentName, taken }: { studentId: string; studentName: string; taken: string[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const free = (["father", "mother", "guardian"] as const).filter((r) => r === "guardian" || !taken.includes(r));
  const [v, setV] = React.useState({ relation: free[0] as "father" | "mother" | "guardian", name: "", mobile: "", occupation: "", isPrimary: false });
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus /> Add parent / guardian
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add a parent or guardian</DialogTitle>
            <DialogDescription>They sign in to the parent app with this mobile number and see {studentName.split(" ")[0]} (and any brothers or sisters) there.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Relation">
                <Select value={v.relation} onChange={(e) => setV((x) => ({ ...x, relation: e.target.value as typeof v.relation }))}>
                  {free.map((r) => (
                    <option key={r} value={r}>
                      {REL[r]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Mobile">
                <Input inputMode="numeric" value={v.mobile} onChange={(e) => setV((x) => ({ ...x, mobile: e.target.value }))} />
              </Field>
            </div>
            <Field label="Name">
              <Input value={v.name} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} />
            </Field>
            <Field label="Occupation">
              <Input value={v.occupation} onChange={(e) => setV((x) => ({ ...x, occupation: e.target.value }))} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.isPrimary} onChange={(e) => setV((x) => ({ ...x, isPrimary: e.target.checked }))} className="size-4 accent-[var(--primary)]" />
              Make main contact
            </label>
          </div>
          {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const res = await linkGuardianAction(studentId, { ...v, occupation: v.occupation || null, isPrimary: v.isPrimary || undefined });
                  if (!res.ok) return void setError(res.error.message);
                  toast.success(res.data ? `${v.name} added — they get an SMS with how to sign in` : `${v.name} added to their existing login`);
                  setOpen(false);
                  setV({ relation: free[0], name: "", mobile: "", occupation: "", isPrimary: false });
                  router.refresh();
                })
              }
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* --------------------------------------------------------------- documents */

export type DocumentView = { id: string; title: string; name: string; mimeType: string; sizeBytes: number; url: string; createdAt: Date | string };

export function DocumentsPanel({ studentId, docs, canManage }: { studentId: string; docs: DocumentView[]; canManage: boolean }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [title, setTitle] = React.useState("");
  const [pending, start] = React.useTransition();
  const [removing, setRemoving] = React.useState<DocumentView | null>(null);
  const SUGGEST = ["Birth certificate", "Aadhaar card", "Transfer certificate", "Previous report card", "Medical certificate", "Photo"];
  const kb = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

  return (
    <div className="grid gap-4">
      {canManage && (
        <div className="rounded-2xl border border-dashed bg-card/60 p-4">
          {!file ? (
            <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-2 py-4 text-sm text-muted-foreground hover:text-foreground">
              <Upload className="size-5 text-primary" />
              <span>
                <span className="font-medium text-primary">Upload a document</span> — PDF or photo, up to 10 MB
              </span>
            </button>
          ) : (
            <div className="grid gap-3">
              <p className="flex items-center gap-2 text-sm">
                <FileText className="size-4 text-primary" /> {file.name} <span className="text-muted-foreground">· {kb(file.size)}</span>
              </p>
              <Field label="What is it?">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Birth certificate" list="doc-titles" />
              </Field>
              <datalist id="doc-titles">
                {SUGGEST.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setFile(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const form = new FormData();
                      form.set("file", file);
                      form.set("title", title);
                      const res = await addDocumentAction(studentId, form);
                      if (!res.ok) return void toast.error(res.error.message);
                      toast.success("Document saved");
                      setFile(null);
                      setTitle("");
                      router.refresh();
                    })
                  }
                >
                  Save document
                </Button>
              </div>
            </div>
          )}
          <input
            ref={input}
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f) setTitle(f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
              e.target.value = "";
            }}
          />
        </div>
      )}
      {docs.length ? (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-soft">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <FileText className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <a href={d.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium hover:text-primary">
                  {d.title}
                </a>
                <p className="text-xs text-muted-foreground">
                  {d.mimeType === "application/pdf" ? "PDF" : "Image"} · {kb(d.sizeBytes)} · added {fmtDate(d.createdAt as string, "dayMonth")}
                </p>
              </div>
              {canManage && (
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${d.title}`} onClick={() => setRemoving(d)}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !canManage && <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">No documents yet.</p>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        tone="danger"
        title={`Remove “${removing?.title}”?`}
        confirmLabel="Remove"
        onConfirm={async () => {
          const res = await removeDocumentAction(removing!.id);
          if (res.ok) router.refresh();
          return res;
        }}
      />
    </div>
  );
}
