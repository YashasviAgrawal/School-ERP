"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, BookOpen, Camera, Pencil, Plus, School, ShieldCheck, UserRoundCheck, X } from "lucide-react";
import { formatPhone, StaffProfileInput, type StaffDetail, type TeacherWeek } from "@erp/contracts";
import { Avatar, Badge, Button, Card, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Skeleton, cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { uploadFile } from "@/lib/files";
import { formatDate, timeAgo } from "@/lib/format";
import { apiFieldErrors, check, type FieldErrors } from "@/lib/forms";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { Week } from "../timetable/teachers-page";
import { AssignClassDialog } from "./assign-class";
import { PersonalFields, profileBody, profileFrom, RoleTag, STAFF_GENDER, WorkFields, type ProfileDraft } from "./staff-form";

export function StaffProfile({ id }: { id: string }) {
  return (
    <RequirePermission permission="staff.view">
      <Profile id={id} />
    </RequirePermission>
  );
}

type Teaching = { sectionId: string; label: string; classTeacher: boolean; subjects: { id: string; name: string }[] };

/** What they teach, one entry per section: class teacher or not, and the subjects. */
function bySection(classes: StaffDetail["classes"]): Teaching[] {
  const out = new Map<string, Teaching>();
  for (const c of classes) {
    const t = out.get(c.sectionId) ?? { sectionId: c.sectionId, label: c.label, classTeacher: false, subjects: [] };
    if (c.kind === "class_teacher") t.classTeacher = true;
    else if (c.subject && c.subjectId) t.subjects.push({ id: c.subjectId, name: c.subject });
    out.set(c.sectionId, t);
  }
  return [...out.values()];
}

function Profile({ id }: { id: string }) {
  const { can, me } = useSession();
  const canManage = can("staff.manage");
  const canAssign = can("assignments.manage");
  const canWeek = can("timetable.view") || can("timetable.manage");
  const staff = useApi<StaffDetail>(`/staff/${id}`);
  const week = useApi<TeacherWeek>(canWeek ? `/timetable/teachers/${id}` : null);
  const [editing, setEditing] = React.useState(false);
  const [assigning, setAssigning] = React.useState(false);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const photoInput = React.useRef<HTMLInputElement>(null);

  if (staff.error) return <ErrorState error={staff.error} onRetry={staff.reload} />;
  const s = staff.data;
  if (!s)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-40" />
        <Skeleton className="h-72" />
      </div>
    );

  const setPhoto = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error("Pick a photo: JPG, PNG or WebP.");
    setPhotoBusy(true);
    try {
      const attached = await uploadFile("staff-photo", file);
      staff.setData(await api.put<StaffDetail>(`/staff/${s.membershipId}/photo`, attached));
      toast.success("Photo updated");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  };

  const teaching = bySection(s.classes);

  /** Takes them off a section's subject (or its class teacher job), with a way back. */
  const takeOff = async (t: Teaching, subject: { id: string; name: string } | null) => {
    const path = subject ? `/academics/sections/${t.sectionId}/subjects/${subject.id}/teacher` : `/academics/sections/${t.sectionId}/class-teacher`;
    const what = subject ? `${subject.name} in ${t.label}` : `class teacher of ${t.label}`;
    try {
      await api.put(path, { membershipId: null });
      staff.reload();
      week.reload();
      toast.success(`${s.name.split(" ")[0]} is no longer ${subject ? "teaching " : ""}${what}`, {
        action: {
          label: "Undo",
          onClick: () =>
            void api
              .put(path, { membershipId: s.membershipId })
              .then(() => {
                staff.reload();
                week.reload();
              })
              .catch((e) => toast.error(errorMessage(e))),
        },
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const isMe = me?.user.id === s.userId;
  const facts = [
    { label: "Employee no.", value: s.employeeNo },
    { label: "Mobile", value: s.phone ? `+91 ${formatPhone(s.phone)}` : null },
    { label: "Email", value: s.email },
    { label: "Joined on", value: s.joinedOn ? formatDate(s.joinedOn) : null },
  ];

  return (
    <div>
      <Link href="/staff" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Teachers and staff
      </Link>

      <Card className="mb-6 overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-primary/15 via-primary/5 to-transparent" />
        <div className="flex flex-col gap-4 px-6 pb-6 md:flex-row md:items-start md:gap-5">
          <div className="relative -mt-12 w-fit shrink-0">
            <Avatar name={s.name} src={s.photoUrl} size={96} className="ring-4" />
            {canManage && (
              <>
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && void setPhoto(e.target.files[0])}
                />
                <button
                  type="button"
                  onClick={() => photoInput.current?.click()}
                  className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-soft transition hover:text-foreground disabled:opacity-60"
                  aria-label={s.photoUrl ? "Change the photo" : "Add a photo"}
                  disabled={photoBusy}
                >
                  <Camera className="size-4" />
                </button>
              </>
            )}
          </div>
          <div className="min-w-0 flex-1 md:pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{s.name}</h1>
              {s.status === "suspended" ? <Badge tone="warning">Suspended</Badge> : <Badge tone="success">Working</Badge>}
              {isMe && <Badge tone="outline">You</Badge>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <RoleTag role={s.role} className="font-medium text-foreground" />
              {[s.designation, s.department].filter(Boolean).length > 0 && <span>{[s.designation, s.department].filter(Boolean).join(" · ")}</span>}
              <span className="inline-flex items-center gap-1">
                <UserRoundCheck className="size-3.5" /> {s.lastSignInAt ? `Signed in ${timeAgo(s.lastSignInAt).toLowerCase()}` : "Hasn't signed in yet"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 md:pt-4">
            {can("roles.manage") && (
              <Button variant="outline" asChild>
                <Link href="/team">
                  <ShieldCheck /> Role and access
                </Link>
              </Button>
            )}
            {canManage && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil /> Edit profile
              </Button>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-2 border-t md:grid-cols-4">
          {facts.map((f, i) => (
            <div
              key={f.label}
              className={`min-w-0 px-6 py-4 ${i % 2 ? "border-l" : ""} ${i >= 2 ? "border-t md:border-t-0" : ""} ${i === 2 ? "md:border-l" : ""}`}
            >
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="mt-0.5 truncate font-medium">{f.value ?? <span className="text-muted-foreground">Not given</span>}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {s.status === "suspended" && (
        <Note tone="warning" className="mb-6" title="Suspended">
          They can&apos;t sign in to this school until someone who manages team access lets them back in.
        </Note>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Teaches this year</h2>
            {canAssign && (
              <Button size="sm" onClick={() => setAssigning(true)}>
                <Plus /> Assign a class
              </Button>
            )}
          </div>
          {teaching.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed px-6 py-10 text-center">
              <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <BookOpen className="size-5" />
              </div>
              <p className="font-medium">No classes this year</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                {canAssign
                  ? `Assign a class to make ${s.name.split(" ")[0]} its class teacher or a subject teacher there.`
                  : "The office assigns class teachers and subject teachers."}
              </p>
              {canAssign && (
                <Button className="mt-4" onClick={() => setAssigning(true)}>
                  <Plus /> Assign a class
                </Button>
              )}
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {teaching.map((t) => (
                <li key={t.sectionId} className="flex h-full items-start gap-3 rounded-2xl border p-4">
                  <Link
                    href={`/students?sectionId=${t.sectionId}`}
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/25 text-sm font-semibold text-primary-ink transition hover:bg-primary/40"
                    aria-label={`Students of ${t.label}`}
                  >
                    {t.label.replace(/\s+/g, "")}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{t.label}</span>
                      {t.classTeacher && (
                        <Chip tone="primary" onRemove={canAssign ? () => takeOff(t, null) : undefined} what={`class teacher of ${t.label}`}>
                          Class teacher
                        </Chip>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {t.subjects.length ? (
                        t.subjects.map((x) => (
                          <Chip key={x.id} onRemove={canAssign ? () => takeOff(t, x) : undefined} what={`${x.name} in ${t.label}`}>
                            {x.name}
                          </Chip>
                        ))
                      ) : (
                        <span className="text-sm text-muted-foreground">No subject here</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-6">
          <h2 className="mb-4 font-semibold">Details</h2>
          <dl className="space-y-4">
            {[
              ["Gender", s.gender ? STAFF_GENDER[s.gender] : null],
              ["Date of birth", s.dateOfBirth ? formatDate(s.dateOfBirth) : null],
              ["Qualification", s.qualification],
              ["Department", s.department],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-0.5">{v ?? <span className="text-muted-foreground">Not given</span>}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-muted-foreground">Address</dt>
              <dd className="mt-0.5 whitespace-pre-line">{s.address ?? <span className="text-muted-foreground">Not given</span>}</dd>
            </div>
          </dl>
        </Card>
      </div>

      {canWeek && (teaching.length > 0 || week.data?.entries.length) ? (
        <div className="mt-6">
          {week.error && !week.data ? <ErrorState error={week.error} onRetry={week.reload} /> : <Week data={week.data ?? null} title="Their week" />}
          <p className="mt-2 text-xs text-muted-foreground">
            Periods come from each section&apos;s timetable.{" "}
            <Link href={`/timetable/teachers?teacher=${s.membershipId}`} className="font-medium text-primary-ink hover:underline">
              Compare with other teachers
            </Link>
          </p>
        </div>
      ) : null}

      {canManage && <EditStaffDialog s={s} open={editing} onOpenChange={setEditing} onSaved={(next) => staff.setData(next)} />}
      {canAssign && (
        <AssignClassDialog
          open={assigning}
          onOpenChange={setAssigning}
          teacher={{ membershipId: s.membershipId, name: s.name }}
          onSaved={() => {
            staff.reload();
            week.reload();
          }}
        />
      )}
    </div>
  );
}

function EditStaffDialog({
  s,
  open,
  onOpenChange,
  onSaved,
}: {
  s: StaffDetail;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved: (s: StaffDetail) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        {/* mounts with the dialog, so it opens with the profile as saved */}
        <EditStaffForm s={s} onSaved={onSaved} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EditStaffForm({ s, onSaved, onClose }: { s: StaffDetail; onSaved: (s: StaffDetail) => void; onClose: () => void }) {
  const [d, setD] = React.useState<ProfileDraft>(() => profileFrom(s));
  const [serverErrors, setServerErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const set = (k: keyof ProfileDraft, v: string) => {
    setServerErrors({});
    setServerError(null);
    setD((x) => ({ ...x, [k]: v }));
  };
  const body = profileBody(d);
  const checked = check(StaffProfileInput, body);
  const errors = checked.ok ? serverErrors : checked.errors;
  const unchanged = JSON.stringify(body) === JSON.stringify(profileBody(profileFrom(s)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checked.ok || unchanged) return;
    setBusy(true);
    try {
      onSaved(await api.patch<StaffDetail>(`/staff/${s.membershipId}`, body));
      toast.success("Profile saved");
      onClose();
    } catch (err) {
      setServerErrors(apiFieldErrors(err) ?? {});
      setServerError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <DialogHeader>
        <DialogTitle>Edit {s.name}&apos;s profile</DialogTitle>
        <DialogDescription>
          Their name, mobile number and email are their own sign-in; they change those from their account. Their role is changed in Team access.
        </DialogDescription>
      </DialogHeader>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <WorkFields d={d} set={set} errors={errors} />
        <PersonalFields d={d} set={set} errors={errors} />
      </div>
      {serverError && (
        <Note tone="danger" className="mt-4">
          {serverError}
        </Note>
      )}
      <DialogFooter className="mt-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} disabled={unchanged || !checked.ok}>
          <School /> Save profile
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A subject or the class-teacher job, with a × to take the teacher off it. */
function Chip({ children, tone, onRemove, what }: { children: React.ReactNode; tone?: "primary"; onRemove?: () => void; what: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full py-0.5 text-xs font-medium",
        onRemove ? "pl-2.5 pr-1" : "px-2.5",
        tone === "primary" ? "bg-primary-soft text-primary-soft-foreground" : "bg-muted text-foreground/80",
      )}
    >
      {children}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="grid size-4 place-items-center rounded-full transition hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Take off ${what}`}
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}
