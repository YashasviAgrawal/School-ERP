"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, MoreHorizontal, Pencil, Power, RotateCcw, Smartphone, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { Avatar } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ChangeMobileDialog } from "./change-mobile-dialog";
import { addStaffAction, confirmMobileChangeAction, requestMobileChangeAction, setStaffStatusAction, updateStaffAction, uploadMyPhotoAction, uploadStaffPhotoAction } from "@/server/core/people/actions";
import { cn, prettyMobile } from "@/lib/utils";

const DESIGNATIONS = ["Principal", "Vice Principal", "Coordinator", "Teacher", "PRT", "TGT", "PGT", "Office Staff", "Accountant", "Librarian", "Lab Assistant", "Counsellor", "Sports Teacher"];

type Details = { name: string; email: string; employeeNo: string; designation: string; department: string; qualifications: string; joiningDate: string; gender: string };

function DetailFields({ v, set, nameLocked }: { v: Details; set: (k: keyof Details, value: string) => void; nameLocked?: boolean }) {
  return (
    <>
      <Field label="Full name" required hint={nameLocked ? "They have signed in, so they keep their name up to date themselves." : undefined}>
        <Input value={v.name} onChange={(e) => set("name", e.target.value)} disabled={nameLocked} />
      </Field>
      <Field label="Email" hint="Optional — lets them sign in with email and password too">
        <Input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} disabled={nameLocked} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Designation">
          <Input value={v.designation} onChange={(e) => set("designation", e.target.value)} list="designations" />
        </Field>
        <Field label="Department">
          <Input value={v.department} onChange={(e) => set("department", e.target.value)} placeholder="e.g. Science" />
        </Field>
      </div>
      <datalist id="designations">
        {DESIGNATIONS.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Employee no.">
          <Input value={v.employeeNo} onChange={(e) => set("employeeNo", e.target.value)} placeholder="Automatic" />
        </Field>
        <Field label="Joined on">
          <Input type="date" value={v.joiningDate} onChange={(e) => set("joiningDate", e.target.value)} />
        </Field>
        <Field label="Gender">
          <Select value={v.gender} onChange={(e) => set("gender", e.target.value)}>
            <option value="">—</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </Select>
        </Field>
      </div>
      <Field label="Qualifications">
        <Input value={v.qualifications} onChange={(e) => set("qualifications", e.target.value)} placeholder="e.g. M.Sc., B.Ed." />
      </Field>
    </>
  );
}

const payload = (v: Details) => ({
  name: v.name,
  email: v.email || null,
  employeeNo: v.employeeNo || null,
  designation: v.designation || "Teacher",
  department: v.department || null,
  qualifications: v.qualifications || null,
  joiningDate: v.joiningDate || null,
  gender: (v.gender || null) as "male" | "female" | "other" | null,
});

export function AddStaffButton({ roles, suggestedEmployeeNo }: { roles: { id: string; name: string; systemKey: string | null }[]; suggestedEmployeeNo: string }) {
  const router = useRouter();
  const blank: Details = { name: "", email: "", employeeNo: "", designation: "Teacher", department: "", qualifications: "", joiningDate: "", gender: "" };
  const teacher = roles.find((r) => r.systemKey === "teacher")?.id ?? "";
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(blank);
  const [mobile, setMobile] = React.useState("");
  const [roleId, setRoleId] = React.useState(teacher);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <Button
        onClick={() => {
          setV(blank);
          setMobile("");
          setRoleId(teacher);
          setError(null);
          setOpen(true);
        }}
      >
        <UserPlus /> Add staff
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a staff member</DialogTitle>
            <DialogDescription>They sign in to the Teacher app with their mobile number — no password to share.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid grid-cols-[1fr_1fr] gap-3">
              <Field label="Mobile number" required>
                <Input inputMode="numeric" autoFocus value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="10 digits" />
              </Field>
              <Field label="Role" hint="What they can do">
                <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <DetailFields v={{ ...v, employeeNo: v.employeeNo }} set={(k, x) => setV((s) => ({ ...s, [k]: x }))} />
            <p className="-mt-2 text-xs text-muted-foreground">Employee no. will be {v.employeeNo || suggestedEmployeeNo} if left blank.</p>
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
                  const res = await addStaffAction({ ...payload(v), mobile, roleIds: roleId ? [roleId] : [] });
                  if (!res.ok) return void setError(res.error.message);
                  toast.success(`${v.name} added`, { description: res.data.reusedAccount ? "They already use VPS — same login, now with your school too." : "They get an SMS with how to sign in." });
                  setOpen(false);
                  router.push(`/admin/staff/${res.data.id}`);
                })
              }
            >
              Add staff member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EditStaffButton({ staffId, initial, nameLocked }: { staffId: string; initial: Details; nameLocked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setV(initial);
          setError(null);
          setOpen(true);
        }}
      >
        <Pencil /> Edit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit staff details</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <DetailFields v={v} set={(k, x) => setV((s) => ({ ...s, [k]: x }))} nameLocked={nameLocked} />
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
                  const res = await updateStaffAction(staffId, payload(v));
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

/** The photo on a staff profile. `self` is the teacher app's own profile, which needs no staff.manage. */
export function StaffPhoto({ staffId, name, src, canEdit, self = false, size = 88 }: { staffId: string; name: string; src: string | null; canEdit: boolean; self?: boolean; size?: number }) {
  const router = useRouter();
  const input = React.useRef<HTMLInputElement>(null);
  const [pending, start] = React.useTransition();
  const P = useT().teacher.pf;
  if (!canEdit) return <Avatar name={name} src={src} size={size} className="ring-4" />;
  return (
    <button type="button" onClick={() => input.current?.click()} className="group relative shrink-0 rounded-full" aria-label={P.changePhoto}>
      <Avatar name={name} src={src} size={size} className="ring-4" />
      {self && (
        <span className="absolute bottom-0 right-0 flex size-7 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground">
          <Camera className="size-3.5" />
        </span>
      )}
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
            const res = self ? await uploadMyPhotoAction(form) : await uploadStaffPhotoAction(staffId, form);
            if (!res.ok) return void toast.error(res.error.message);
            toast.success(P.photoUpdated);
            router.refresh();
          });
          e.target.value = "";
        }}
      />
    </button>
  );
}

export function StaffMenu({ staffId, userId, name, mobile, status, isSelf, teachingCount }: { staffId: string; userId: string; name: string; mobile: string | null; status: "active" | "inactive"; isSelf: boolean; teachingCount: number }) {
  const router = useRouter();
  const [deactivate, setDeactivate] = React.useState(false);
  const [changeMobile, setChangeMobile] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const first = name.split(" ")[0];
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {!isSelf && (
            <DropdownMenuItem onSelect={() => setChangeMobile(true)}>
              <Smartphone /> Change mobile number
            </DropdownMenuItem>
          )}
          {status === "active" ? (
            !isSelf && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setDeactivate(true)} className="text-danger focus:text-danger">
                  <Power /> Deactivate
                </DropdownMenuItem>
              </>
            )
          ) : (
            <DropdownMenuItem
              onSelect={async () => {
                const res = await setStaffStatusAction(staffId, "active");
                if (!res.ok) return void toast.error(res.error.message);
                toast.success(`${first} can sign in again`, { description: "Give them classes in Teacher assignments." });
                router.refresh();
              }}
            >
              <RotateCcw /> Reactivate
            </DropdownMenuItem>
          )}
          {isSelf && status === "active" && <p className="px-2 py-1.5 text-xs text-muted-foreground">Change your own number from your profile.</p>}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={deactivate}
        onOpenChange={setDeactivate}
        tone="danger"
        title={`Deactivate ${name}?`}
        description={`${first} is signed out of your school straight away and can't sign in again.${teachingCount ? ` They are removed from ${teachingCount} teaching assignment${teachingCount === 1 ? "" : "s"} this year — reassign those classes next.` : ""} Their past work stays.`}
        confirmLabel="Deactivate"
        onConfirm={async () => {
          const res = await setStaffStatusAction(staffId, "inactive", reason);
          if (res.ok) {
            toast.success(`${first} deactivated`);
            router.refresh();
          }
          return res;
        }}
      >
        <Field label="Reason" hint="Kept in the audit log, e.g. Resigned on 30 June">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20" />
        </Field>
      </ConfirmDialog>

      <ChangeMobileDialog
        open={changeMobile}
        onOpenChange={setChangeMobile}
        personName={name}
        currentMobile={prettyMobile(mobile)}
        request={(m) => requestMobileChangeAction("staff", userId, m)}
        confirm={(m, code) => confirmMobileChangeAction("staff", userId, m, code)}
      />
    </>
  );
}
