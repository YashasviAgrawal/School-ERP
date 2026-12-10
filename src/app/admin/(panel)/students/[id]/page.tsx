import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Award, CalendarCheck, Droplet, FileText, GraduationCap, Home, Cake, Hash, History, Users } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { contactVisibility, getStudentProfile, sectionOptions } from "@/server/core/people/students";
import { getSettings } from "@/server/core/settings";
import { access, attendanceTotals, studentMonth } from "@/server/modules/attendance/service";
import { StudentMonthGrid } from "@/components/attendance/month-bits";
import { STATUS_STYLE } from "@/components/calendar/styles";
import { Badge } from "@/components/ui/badge";
import { Avatar, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { NoAccess } from "@/components/common/states";
import { AddGuardianButton, DocumentsPanel, EditStudentButton, GuardianCard, StudentMenu, StudentPhoto } from "@/components/people/student-controls";
import { fmtDate, todayISO } from "@/lib/dates";
import { cn, prettyMobile } from "@/lib/utils";
import { FROM_LABEL, loginStatus } from "@/server/core/identity/student-login";
import { StudentLoginBox } from "@/components/people/student-login-admin";

export const metadata = { title: "Student" };

const OUTCOME: Record<string, { label: string; tone: "success" | "warning" | "neutral" | "info" | "danger" }> = {
  active: { label: "Studying", tone: "success" },
  transferred: { label: "Moved section", tone: "info" },
  promoted: { label: "Promoted", tone: "success" },
  detained: { label: "Repeated the year", tone: "warning" },
  left: { label: "Left", tone: "neutral" },
  completed: { label: "Completed the year", tone: "neutral" },
};

function age(dob: string, today: string) {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export default async function StudentProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const ctx = await getAdminContext();
  if (!ctx.perms.has("students.view")) return <NoAccess what="students" />;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const data = await withAdmin(async (tx) => {
    const profile = await getStudentProfile(tx, ctx.school.id, id);
    if (!profile) return null;
    const placeIn = ctx.session?.status === "closed" ? ctx.currentSession : ctx.session;
    const [settings, sections] = await Promise.all([getSettings(tx, ctx.school.id), placeIn ? sectionOptions(tx, ctx.school.id, placeIn.id) : []]);
    // This year's attendance, for anyone who may see this student's class register.
    const attSection = profile.current?.sectionId ?? profile.history[0]?.sectionId ?? null;
    const showAttendance = ctx.perms.moduleEnabled("attendance") && !!profile.session && !!attSection && access(ctx.perms, attSection).view;
    const day = todayISO(ctx.school.timeZone);
    const attendance = showAttendance
      ? {
          totals: (await attendanceTotals(tx, ctx.school.id, { sessionId: profile.session!.id, studentIds: [id] })).get(id) ?? null,
          month: await studentMonth(tx, ctx.school.id, id, day.slice(0, 7), day),
        }
      : null;
    const login = await loginStatus(tx, ctx.school.id, id);
    return { profile, settings, sections, attendance, login };
  });
  if (!data) notFound();
  const { student, current, history, guardians, siblings, documents } = data.profile;
  const sectionId = current?.sectionId ?? history[0]?.sectionId ?? null;
  if (!ctx.perms.schoolWide("students.view") && !ctx.perms.can("students.view", { sectionId })) return <NoAccess what="this student" back="/admin/students" />;

  const canManage = ctx.perms.has("students.manage") && !ctx.readOnly;
  const canContact = contactVisibility(ctx.perms, data.settings["privacy.hideGuardianContactsFromTeachers"])(sectionId);
  const today = todayISO(ctx.school.timeZone);
  const statusBadge = student.status === "active" ? null : student.status === "left" ? <Badge tone="neutral">Left {student.leftAt ? fmtDate(student.leftAt) : ""}</Badge> : <Badge tone="info">Alumni</Badge>;

  const facts = [
    { icon: Cake, label: "Date of birth", value: student.dateOfBirth ? `${fmtDate(student.dateOfBirth, "long")} · ${age(student.dateOfBirth, today)} yrs` : null },
    { icon: Users, label: "Gender", value: student.gender ? { male: "Boy", female: "Girl", other: "Other" }[student.gender] : null },
    { icon: Droplet, label: "Blood group", value: student.bloodGroup },
    { icon: Hash, label: "Admission", value: `${student.admissionNo}${student.admissionDate ? ` · ${fmtDate(student.admissionDate)}` : ""}` },
    { icon: Home, label: "Address", value: [student.addressLine, student.city, student.state, student.pincode].filter(Boolean).join(", ") || null },
  ];

  return (
    <div>
      <Link href="/admin/students" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Students
      </Link>

      <div className="relative mb-6 overflow-hidden rounded-3xl border bg-card shadow-soft">
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-br from-primary/20 via-primary/5 to-transparent" />
        <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-end">
          <StudentPhoto studentId={student.id} name={student.name} src={student.photo} canEdit={canManage} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{student.name}</h1>
              {statusBadge}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {current ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 font-semibold text-primary">
                  <GraduationCap className="size-4" /> {current.label}
                  {current.rollNumber != null && <span className="font-normal opacity-80">· Roll {current.rollNumber}</span>}
                </span>
              ) : (
                student.status === "active" && <Badge tone="warning">Not in a class this year</Badge>
              )}
              <span className="tabular-nums">Adm. {student.admissionNo}</span>
              {siblings.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  · Sibling{siblings.length > 1 ? "s" : ""}:
                  {siblings.map((s) => (
                    <Link key={s.id} href={`/admin/students/${s.id}`} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">
                      <Avatar name={s.name} src={s.photo} size={20} /> {s.name.split(" ")[0]}
                    </Link>
                  ))}
                </span>
              )}
            </div>
          </div>
          {canManage && (
            <div className="flex gap-2">
              <EditStudentButton
                student={{
                  id: student.id,
                  firstName: student.firstName,
                  lastName: student.lastName,
                  gender: student.gender,
                  dateOfBirth: student.dateOfBirth,
                  bloodGroup: student.bloodGroup,
                  admissionNo: student.admissionNo,
                  admissionDate: student.admissionDate,
                  addressLine: student.addressLine,
                  city: student.city,
                  state: student.state,
                  pincode: student.pincode,
                }}
              />
              <StudentMenu
                studentId={student.id}
                name={student.name}
                status={student.status}
                sections={data.sections}
                currentSectionId={current?.sectionId ?? null}
                today={today}
                leaverDays={data.settings["family.leaverAccessDays"]}
              />
            </div>
          )}
        </div>
      </div>

      <Tabs defaultValue={["overview", "parents", "history", "documents"].includes(tab) ? tab : "overview"}>
        <TabsList className="mb-5">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="parents">Parents ({guardians.length})</TabsTrigger>
          <TabsTrigger value="history">Class history</TabsTrigger>
          <TabsTrigger value="documents">Documents{documents.length ? ` (${documents.length})` : ""}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
            <div className="grid gap-5">
              <section className="rounded-2xl border bg-card shadow-soft">
                <h2 className="border-b px-5 py-3 text-sm font-semibold">Details</h2>
                <dl className="grid gap-x-6 sm:grid-cols-2">
                  {facts.map((f) => (
                    <div key={f.label} className="flex items-start gap-3 border-b px-5 py-3.5 last:border-0 sm:[&:nth-last-child(2)]:border-0">
                      <f.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">{f.label}</dt>
                        <dd className={cn("mt-0.5 text-sm", !f.value && "text-muted-foreground/70")}>{f.value ?? "Not added"}</dd>
                      </div>
                    </div>
                  ))}
                </dl>
              </section>
              {data.attendance && (
                <section className="rounded-2xl border bg-card shadow-soft">
                  <div className="flex items-center justify-between border-b px-5 py-3">
                    <h2 className="flex items-center gap-2 text-sm font-semibold">
                      <CalendarCheck className="size-4 text-primary" /> Attendance this year
                    </h2>
                    {current && (
                      <Link href={`/admin/reports/attendance?section=${current.sectionId}`} className="text-xs font-medium text-primary hover:underline">
                        Class register
                      </Link>
                    )}
                  </div>
                  <div className="grid gap-5 p-5 md:grid-cols-[1fr_260px]">
                    <div>
                      {data.attendance.totals?.days ? (
                        <>
                          <p
                            className={cn(
                              "text-4xl font-semibold tracking-tight tabular-nums",
                              (data.attendance.totals.percent ?? 0) < data.settings["attendance.defaulterBelow"] ? "text-danger" : "text-success",
                            )}
                          >
                            {data.attendance.totals.percent}%
                          </p>
                          <p className="text-sm text-muted-foreground">
                            In school {data.attendance.totals.present + data.attendance.totals.late} of {data.attendance.totals.days} days
                            {(data.attendance.totals.percent ?? 0) < data.settings["attendance.defaulterBelow"] && ` · below the ${data.settings["attendance.defaulterBelow"]}% requirement`}
                          </p>
                          <div className="mt-4 grid grid-cols-4 gap-2">
                            {(["present", "absent", "late", "leave"] as const).map((k) => (
                              <div key={k} className="rounded-xl bg-muted/60 px-2 py-2 text-center">
                                <p className="text-lg font-semibold tabular-nums">{data.attendance!.totals![k]}</p>
                                <p className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                                  <span className={cn("size-1.5 rounded-full", STATUS_STYLE[k].dot)} /> {STATUS_STYLE[k].label}
                                </p>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground">No attendance marked for this student yet this session.</p>
                      )}
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground">{fmtDate(`${today.slice(0, 7)}-01`, "dayMonth").split(" ")[1]} so far</p>
                      <StudentMonthGrid month={data.attendance.month.month} days={data.attendance.month.days} today={today} />
                    </div>
                  </div>
                </section>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  ...(data.attendance ? [] : [{ icon: CalendarCheck, title: "Attendance", text: "This year's attendance appears here once the school marks it in VPS." }]),
                  { icon: Award, title: "Marks & report cards", text: "Test marks and report cards appear here once results are published." },
                ].map((c) => (
                  <div key={c.title} className="rounded-2xl border border-dashed bg-card/50 p-4">
                    <c.icon className="size-4 text-primary" />
                    <p className="mt-2 text-sm font-semibold">{c.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{c.text}</p>
                  </div>
                ))}
              </div>
            </div>
            <section className="self-start rounded-2xl border bg-card shadow-soft">
              <div className="flex items-center justify-between border-b px-5 py-3">
                <h2 className="text-sm font-semibold">Parents</h2>
                <Link href="?tab=parents" className="text-xs font-medium text-primary hover:underline">
                  Manage
                </Link>
              </div>
              {guardians.length ? (
                <ul className="divide-y">
                  {guardians.map((g) => (
                    <li key={g.linkId} className="flex items-center gap-3 px-5 py-3">
                      <Avatar name={g.name} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{g.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {{ father: "Father", mother: "Mother", guardian: "Guardian" }[g.relation]}
                          {canContact && g.mobile ? ` · ${prettyMobile(g.mobile)}` : ""}
                        </p>
                      </div>
                      <span className={cn("size-2 rounded-full", g.lastSeenAt ? "bg-success" : "bg-muted-foreground/30")} title={g.lastSeenAt ? "Uses the app" : "Not on the app yet"} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-6 text-center text-sm text-muted-foreground">No parent added — nobody can see {student.firstName} in the app yet.</p>
              )}
            </section>
          </div>
        </TabsContent>

        <TabsContent value="parents">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">Each parent signs in with their own mobile number. One login covers all their children at this school.</p>
            {canManage && <AddGuardianButton studentId={student.id} studentName={student.name} taken={guardians.map((g) => g.relation)} />}
          </div>
          {guardians.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {guardians.map((g) => (
                <GuardianCard key={g.linkId} g={g} canManage={canManage} canContact={canContact} studentName={student.name} />
              ))}
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed bg-card/60 px-4 py-10 text-center text-sm text-muted-foreground">No parents or guardians yet.</p>
          )}
          {(data.login.on || data.settings["auth.studentLogin"]) && (
            <StudentLoginBox studentId={student.id} firstName={student.firstName} on={data.login.on} canManage={canManage} detail={loginDetail(student.firstName, data.login)} />
          )}
        </TabsContent>

        <TabsContent value="history">
          {history.length ? (
            <ol className="relative grid gap-3 before:absolute before:bottom-4 before:left-[19px] before:top-4 before:w-px before:bg-border">
              {history.map((h) => {
                const o = OUTCOME[h.status === "active" ? "active" : (h.outcome ?? h.status)] ?? OUTCOME.active;
                return (
                  <li key={h.id} className="relative flex gap-4">
                    <div className={cn("relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border-4 border-background", h.status === "active" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                      <History className="size-4" />
                    </div>
                    <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border bg-card px-4 py-3 shadow-soft">
                      <p className="w-20 text-sm font-semibold">{h.sessionName}</p>
                      <span className="inline-flex h-6 items-center rounded-md bg-primary/10 px-2 text-xs font-semibold text-primary">{h.label}</span>
                      <span className="text-sm text-muted-foreground">
                        {h.className}
                        {h.rollNumber != null && ` · Roll ${h.rollNumber}`}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {fmtDate(h.fromDate, "dayMonth")} – {h.toDate ? fmtDate(h.toDate, "dayMonth") : "now"}
                      </span>
                      <Badge tone={o.tone} className="ml-auto">
                        {o.label}
                      </Badge>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="rounded-2xl border border-dashed bg-card/60 px-4 py-10 text-center text-sm text-muted-foreground">Not placed in any class yet.</p>
          )}
        </TabsContent>

        <TabsContent value="documents">
          <DocumentsPanel studentId={student.id} docs={documents} canManage={canManage} />
          {!documents.length && canManage && (
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <FileText className="size-3.5" /> Documents are private to the school office; links to them expire after a few minutes.
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** How a student's own login stands, for the office. */
function loginDetail(name: string, l: Awaited<ReturnType<typeof loginStatus>>) {
  if (l.on) {
    const set = l.setByName && l.setAt ? ` Password set by ${l.setByName} on ${fmtDate(l.setAt)}.` : "";
    const last = l.lastSignInAt ? ` Last signed in ${fmtDate(l.lastSignInAt)}.` : " Hasn't signed in yet.";
    return `${name} signs in with admission number ${l.admissionNo}.${set}${last}`;
  }
  if (l.unavailable === "class") return `Not for this class: student login here is for ${FROM_LABEL[l.from]}.`;
  if (l.unavailable === "left") return `${name} is no longer studying here.`;
  return `Off. A parent can turn it on in the parent app, on ${name}'s profile.`;
}
