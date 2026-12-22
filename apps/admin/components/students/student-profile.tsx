"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, Camera, FileBadge, LogOut, MoreHorizontal, Pencil, RotateCcw, Trash2, UserRoundCheck } from "lucide-react";
import { GENDER_LABEL, type StudentDetail, type Structure } from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { uploadFile } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { CertificateList } from "../certificates/certificate-list";
import { ErrorState, RequirePermission } from "../page-state";
import { RecordAccessPanel } from "../privacy/access-log-page";
import { sectionOptions, StudentStatusBadge } from "./shared";
import { DocumentsPanel } from "./student-documents";
import { EditStudentDialog, MoveStudentDialog, StatusDialog } from "./student-edit";
import { GuardiansPanel } from "./student-guardians";
import { AppSignInPanel } from "./student-sign-in";

export function StudentProfile({ id }: { id: string }) {
  return (
    <RequirePermission permission="students.view">
      <Profile id={id} />
    </RequirePermission>
  );
}

/** "11 years" from a date of birth, in the school's calendar. */
function age(dob: string | null) {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number) as [number, number, number];
  const now = new Date();
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years--;
  return years >= 0 ? `${years} years` : null;
}

const ENROLMENT_STATUS: Record<StudentDetail["enrolments"][number]["status"], { label: string; tone: "success" | "primary" | "warning" | "neutral" }> = {
  studying: { label: "Studying", tone: "success" },
  promoted: { label: "Promoted", tone: "primary" },
  detained: { label: "Kept in the same class", tone: "warning" },
  left: { label: "Left", tone: "neutral" },
};

function Profile({ id }: { id: string }) {
  const { can } = useSession();
  const canManage = can("students.manage");
  const student = useApi<StudentDetail>(`/students/${id}`);
  const structure = useApi<Structure>(canManage ? "/academics/structure" : null);
  const [dialog, setDialog] = React.useState<"edit" | "move" | "status" | null>(null);
  const [photoBusy, setPhotoBusy] = React.useState(false);
  const photoInput = React.useRef<HTMLInputElement>(null);

  if (student.error) return <ErrorState error={student.error} onRetry={student.reload} />;
  const s = student.data;
  if (!s)
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-40" />
        <Skeleton className="h-72" />
      </div>
    );

  const changed = (next: StudentDetail) => {
    student.setData(next);
    structure.reload();
  };

  const setPhoto = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error("Pick a photo: JPG, PNG or WebP.");
    setPhotoBusy(true);
    try {
      const attached = await uploadFile("student-photo", file);
      changed(await api.put<StudentDetail>(`/students/${s.id}/photo`, attached));
      toast.success("Photo updated");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPhotoBusy(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  };

  const removePhoto = async () => {
    try {
      changed(await api.delete<StudentDetail>(`/students/${s.id}/photo`));
      toast.success("Photo removed");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const facts = [
    { label: "Admission no.", value: s.admissionNo },
    { label: "Date of birth", value: s.dateOfBirth ? `${formatDate(s.dateOfBirth)} (${age(s.dateOfBirth)})` : null },
    { label: "Gender", value: s.gender ? GENDER_LABEL[s.gender] : null },
    { label: "Blood group", value: s.bloodGroup },
  ];

  return (
    <div>
      <Link href="/students" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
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
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border bg-card text-muted-foreground shadow-soft transition hover:text-foreground disabled:opacity-60"
                      aria-label="Change the photo"
                      disabled={photoBusy}
                    >
                      <Camera className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-48">
                    <DropdownMenuItem onSelect={() => photoInput.current?.click()}>
                      <Camera /> {s.photoUrl ? "Change photo" : "Add a photo"}
                    </DropdownMenuItem>
                    {s.photoUrl && (
                      <DropdownMenuItem tone="danger" onSelect={() => void removePhoto()}>
                        <Trash2 /> Remove photo
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
          <div className="min-w-0 flex-1 md:pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{s.name}</h1>
              <StudentStatusBadge status={s.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {s.classLabel ? (
                <Badge tone="primary" className="text-[13px]">
                  {s.classLabel}
                  {s.rollNo !== null ? ` · Roll ${s.rollNo}` : ""}
                </Badge>
              ) : s.joining ? (
                <Badge tone="info" className="text-[13px]">
                  Joins {s.joining.classLabel} in {s.joining.year}
                </Badge>
              ) : (
                <span>Not in a section this year</span>
              )}
              {s.hasLogin && (
                <span className="inline-flex items-center gap-1">
                  <UserRoundCheck className="size-3.5" /> Has their own app sign-in
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 md:pt-4">
            {can("certificates.issue") && (
              <Button variant="outline" asChild>
                <Link href={`/certificates?issue=1&studentId=${s.id}`}>
                  <FileBadge /> Issue a certificate
                </Link>
              </Button>
            )}
            {canManage && (
              <>
                <Button variant="outline" onClick={() => setDialog("edit")}>
                  <Pencil /> Edit details
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {s.status === "active" && (
                      <DropdownMenuItem onSelect={() => setDialog("move")}>
                        <ArrowRightLeft /> Move to another section
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    {s.status === "active" ? (
                      <DropdownMenuItem tone="danger" onSelect={() => setDialog("status")}>
                        <LogOut /> Mark as left
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onSelect={() => setDialog("status")}>
                        <RotateCcw /> Admit again
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-2 border-t md:grid-cols-4">
          {facts.map((f, i) => (
            <div key={f.label} className={`px-6 py-4 ${i % 2 ? "border-l" : ""} ${i >= 2 ? "border-t md:border-t-0" : ""} ${i === 2 ? "md:border-l" : ""}`}>
              <dt className="text-xs text-muted-foreground">{f.label}</dt>
              <dd className="mt-0.5 font-medium">{f.value ?? <span className="text-muted-foreground">Not given</span>}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {s.status !== "active" && (
        <Note
          tone={s.status === "tc_issued" ? "warning" : "info"}
          className="mb-6"
          title={s.status === "tc_issued" ? "Transfer certificate issued" : "Left the school"}
        >
          {s.leftOn ? `Last day ${formatDate(s.leftOn)}` : ""}
          {s.leftReason ? `: ${s.leftReason}` : ""}.{" "}
          {s.parentsSeeUntil
            ? `Parents can see past records in the app until ${formatDate(s.parentsSeeUntil)}, and nothing new reaches them. After that, parents with no other child here lose the app.`
            : "Parents with no other child here can no longer use the app."}
        </Note>
      )}

      <Tabs defaultValue="overview">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="parents">Parents ({s.guardians.length})</TabsTrigger>
          {canManage && <TabsTrigger value="documents">Documents ({s.documents.length})</TabsTrigger>}
          <TabsTrigger value="years">Years</TabsTrigger>
          {can("certificates.issue") && <TabsTrigger value="certificates">Certificates</TabsTrigger>}
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <Card className="p-6">
              <h2 className="mb-4 font-semibold">Details</h2>
              <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {[
                  ["Admission date", s.admissionDate ? formatDate(s.admissionDate) : null],
                  ["Category", s.category],
                  ["Religion", s.religion],
                  ["Mother tongue", s.motherTongue],
                  ["Previous school", s.previousSchool],
                  ["On record since", formatDate(s.createdAt)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="mt-0.5">{v ?? <span className="text-muted-foreground">Not given</span>}</dd>
                  </div>
                ))}
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Home address</dt>
                  <dd className="mt-0.5 whitespace-pre-line">{s.address ?? <span className="text-muted-foreground">Not given</span>}</dd>
                </div>
              </dl>
            </Card>
            <div className="space-y-6">
              <Card className="p-6">
                <h2 className="mb-4 font-semibold">Parents</h2>
                <ul className="space-y-3">
                  {s.guardians.map((g) => (
                    <li key={g.id} className="flex items-center gap-3">
                      <Avatar name={g.name} size={32} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{g.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {g.relation === "father" ? "Father" : g.relation === "mother" ? "Mother" : "Guardian"}
                          {g.primary ? " · called first" : ""}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
              {canManage && <AppSignInPanel s={s} onChanged={changed} />}
              <RecordAccessPanel studentId={s.id} />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="parents">
          <GuardiansPanel s={s} canManage={canManage} onChanged={changed} />
        </TabsContent>

        {canManage && (
          <TabsContent value="documents">
            <DocumentsPanel s={s} canManage={canManage} onChanged={changed} />
          </TabsContent>
        )}

        <TabsContent value="years">
          <Card className="overflow-hidden">
            <ul className="divide-y">
              {s.enrolments.map((e) => (
                <li key={e.sessionId} className="flex items-center gap-4 px-5 py-3.5">
                  <div className="w-20 shrink-0 font-semibold tabular-nums">{e.year}</div>
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{e.classLabel}</span>
                    {e.rollNo !== null && <span className="text-muted-foreground"> · Roll {e.rollNo}</span>}
                  </div>
                  <Badge tone={ENROLMENT_STATUS[e.status].tone}>{ENROLMENT_STATUS[e.status].label}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        {can("certificates.issue") && (
          <TabsContent value="certificates">
            <CertificateList studentId={s.id} />
          </TabsContent>
        )}
      </Tabs>

      <EditStudentDialog open={dialog === "edit"} onOpenChange={(v) => setDialog(v ? "edit" : null)} s={s} onSaved={changed} />
      <MoveStudentDialog
        open={dialog === "move"}
        onOpenChange={(v) => setDialog(v ? "move" : null)}
        s={s}
        sections={sectionOptions(structure.data)}
        onSaved={changed}
      />
      <StatusDialog open={dialog === "status"} onOpenChange={(v) => setDialog(v ? "status" : null)} s={s} onSaved={changed} />
    </div>
  );
}
