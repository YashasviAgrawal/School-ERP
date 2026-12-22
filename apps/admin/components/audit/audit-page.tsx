"use client";
import * as React from "react";
import { clockLabel } from "../homework/homework-page";
import {
  BookOpenCheck,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CalendarRange,
  ChevronDown,
  Clock,
  ClipboardCheck,
  Eye,
  FileBadge,
  FileBarChart2,
  GraduationCap,
  History,
  IndianRupee,
  KeyRound,
  ListChecks,
  LockKeyhole,
  LogIn,
  Megaphone,
  NotebookPen,
  NotebookText,
  MessageSquareText,
  PenLine,
  Presentation,
  Scale,
  Search,
  Shapes,
  ShieldCheck,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
  UserRoundCheck,
} from "lucide-react";
import {
  AUDIT_ACTIONS,
  CERTIFICATE_LABEL,
  DATA_REQUEST_KINDS,
  DOCUMENT_KINDS,
  PROFILE_FIELDS,
  RELATION_LABEL,
  SCHOOL_STATUS_LABEL,
  idleLabel,
  leaverDaysLabel,
  permissionInfo,
  rupees,
  type AuditEntryView,
  type CertificateKind,
  type ProfileField,
  type SchoolStatus,
  type AuditPage as Page,
} from "@erp/contracts";
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  pluralize,
  toast,
} from "@erp/ui";
import { PlatformVisits } from "./platform-visits";
import { api, errorMessage } from "@/lib/api";
import { dayLabel, formatDateTime, formatTime, indiaDay } from "@/lib/format";
import { ErrorState, RequirePermission } from "../page-state";

const KINDS = [
  { v: "", label: "All changes" },
  { v: "student.", label: "Students" },
  { v: "guardian.", label: "Parents" },
  { v: "staff.", label: "Staff" },
  { v: "certificate.", label: "Certificates" },
  { v: "class.", label: "Classes" },
  { v: "section.", label: "Sections" },
  { v: "subject.", label: "Subjects" },
  { v: "assignment.", label: "Class and subject teachers" },
  { v: "session.", label: "Academic years and promotion" },
  { v: "notice.", label: "Notices" },
  { v: "attendance.", label: "Attendance corrections" },
  { v: "timetable.", label: "Timetable" },
  { v: "timetable.cover.", label: "Cover for absent teachers" },
  { v: "bells.", label: "Bell timings" },
  { v: "holiday.", label: "Holidays" },
  { v: "calendar.", label: "Calendar events" },
  { v: "syllabus.", label: "Syllabus" },
  { v: "lesson.", label: "Daily log" },
  { v: "homework.", label: "Homework" },
  { v: "exam.", label: "Exams and date sheets" },
  { v: "marks.", label: "Marks" },
  { v: "tests.", label: "Class tests" },
  { v: "results.", label: "Results" },
  { v: "grading.", label: "Grading scale" },
  { v: "fees.", label: "Fees" },
  { v: "request", label: "Parent requests" },
  { v: "privacy.", label: "Privacy requests" },
  { v: "school.", label: "School settings" },
  { v: "role.", label: "Roles and permissions" },
  { v: "member.", label: "Team access" },
  { v: "auth.", label: "Sign-ins and passwords" },
];

const ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  auth: { icon: LogIn, tone: "bg-info-soft text-info" },
  role: { icon: ShieldCheck, tone: "bg-primary/10 text-primary" },
  member: { icon: UserCog, tone: "bg-success-soft text-success" },
  student: { icon: GraduationCap, tone: "bg-primary/10 text-primary" },
  guardian: { icon: Users, tone: "bg-info-soft text-info" },
  staff: { icon: UserRound, tone: "bg-success-soft text-success" },
  certificate: { icon: FileBadge, tone: "bg-warning-soft text-warning" },
  class: { icon: Shapes, tone: "bg-muted text-foreground" },
  section: { icon: Shapes, tone: "bg-muted text-foreground" },
  subject: { icon: BookOpenCheck, tone: "bg-muted text-foreground" },
  assignment: { icon: Presentation, tone: "bg-info-soft text-info" },
  session: { icon: CalendarRange, tone: "bg-primary/10 text-primary" },
  notice: { icon: Megaphone, tone: "bg-warning-soft text-warning" },
  school: { icon: MessageSquareText, tone: "bg-info-soft text-info" },
  attendance: { icon: CalendarCheck2, tone: "bg-success-soft text-success" },
  timetable: { icon: CalendarClock, tone: "bg-primary/10 text-primary" },
  bells: { icon: Clock, tone: "bg-muted text-foreground" },
  holiday: { icon: CalendarHeart, tone: "bg-warning-soft text-warning" },
  cover: { icon: UserRoundCheck, tone: "bg-success-soft text-success" },
  calendar: { icon: CalendarDays, tone: "bg-primary/10 text-primary" },
  syllabus: { icon: ListChecks, tone: "bg-primary/10 text-primary" },
  lesson: { icon: NotebookText, tone: "bg-muted text-foreground" },
  homework: { icon: NotebookPen, tone: "bg-info-soft text-info" },
  exam: { icon: FileBarChart2, tone: "bg-primary/10 text-primary" },
  marks: { icon: PenLine, tone: "bg-warning-soft text-warning" },
  results: { icon: ClipboardCheck, tone: "bg-success-soft text-success" },
  grading: { icon: Scale, tone: "bg-muted text-foreground" },
  fees: { icon: IndianRupee, tone: "bg-success-soft text-success" },
  privacy: { icon: LockKeyhole, tone: "bg-primary/10 text-primary" },
  request: { icon: MessageSquareText, tone: "bg-warning-soft text-warning" },
  requests: { icon: MessageSquareText, tone: "bg-warning-soft text-warning" },
};

export function AuditPage() {
  return (
    <RequirePermission permission="audit.view">
      <PageHeader
        eyebrow="Settings"
        title="Audit log"
        description="Every sensitive change in your school: who made it, when, and what it was before. Entries can't be edited or deleted."
      />
      <Tabs defaultValue="changes">
        <TabsList className="mb-5">
          <TabsTrigger value="changes">
            <History /> Changes
          </TabsTrigger>
          <TabsTrigger value="visits">
            <Eye /> Platform visits
          </TabsTrigger>
        </TabsList>
        <TabsContent value="changes">
          <Audit />
        </TabsContent>
        <TabsContent value="visits">
          <PlatformVisits />
        </TabsContent>
      </Tabs>
    </RequirePermission>
  );
}

function Audit() {
  const [typed, setTyped] = React.useState("");
  const [filters, setFilters] = React.useState({ q: "", action: "", from: "", to: "" });
  const fkey = JSON.stringify(filters);
  // the search box filters a moment after typing stops, not on every key
  React.useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === typed.trim() ? f : { ...f, q: typed.trim() })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const [retry, setRetry] = React.useState(0);
  // the entries shown belong to one set of filters; new filters load afresh
  const [page, setPage] = React.useState<{ key: string | null; items: AuditEntryView[]; cursor: string | null; error?: unknown }>({
    key: null,
    items: [],
    cursor: null,
  });
  const [more, setMore] = React.useState(false);

  React.useEffect(() => {
    let stale = false;
    const f = JSON.parse(fkey) as typeof filters;
    api.get<Page>("/audit", { query: { ...f, limit: 40 } }).then(
      (p) => !stale && setPage({ key: fkey, items: p.items, cursor: p.nextCursor }),
      (error: unknown) => !stale && setPage({ key: fkey, items: [], cursor: null, error }),
    );
    return () => {
      stale = true;
    };
  }, [fkey, retry]);

  const loadMore = async () => {
    if (!page.cursor) return;
    setMore(true);
    try {
      const p = await api.get<Page>("/audit", { query: { ...filters, cursor: page.cursor, limit: 40 } });
      setPage((cur) => (cur.key === fkey ? { ...cur, items: [...cur.items, ...p.items], cursor: p.nextCursor } : cur));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMore(false);
    }
  };

  const loading = page.key !== fkey;
  const items = page.items;
  const cursor = page.cursor;

  const days = React.useMemo(() => {
    // one group per day, even when back-dated entries (an import, the demo seed) arrive out of order
    const out = new Map<string, AuditEntryView[]>();
    for (const it of items) {
      const day = indiaDay(it.at);
      out.set(day, [...(out.get(day) ?? []), it]);
    }
    return [...out].map(([day, list]) => ({ day, items: list }));
  }, [items]);

  const filtered = Boolean(filters.q || filters.action || filters.from || filters.to);

  return (
    <div>
      <Card className="mb-6 flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Search by person, role or change"
            className="pl-9"
            aria-label="Search the audit log"
          />
        </div>
        <Select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} className="lg:w-56" aria-label="Kind of change">
          {KINDS.map((k) => (
            <option key={k.v} value={k.v}>
              {k.label}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            aria-label="From"
            className="w-40"
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            aria-label="To"
            className="w-40"
          />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setTyped("");
              setFilters({ q: "", action: "", from: "", to: "" });
            }}
          >
            <X /> Clear
          </Button>
        )}
      </Card>

      {page.error && !loading ? (
        <ErrorState error={page.error} onRetry={() => setRetry((r) => r + 1)} />
      ) : loading && items.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={History}
            title={filtered ? "Nothing matches" : "Nothing logged yet"}
            description={
              filtered ? "Try a wider date range or another search." : "Sign-ins, admissions, certificates, role changes and more appear here as they happen."
            }
          />
        </Card>
      ) : (
        <div className="space-y-8">
          {days.map((d) => (
            <section key={d.day}>
              <h2 className="sticky top-16 z-10 -mx-1 mb-3 bg-background/85 px-1 py-1.5 text-sm font-semibold backdrop-blur">{dayLabel(d.day)}</h2>
              <Card className="divide-y overflow-hidden">
                {d.items.map((it) => (
                  <Entry key={it.id} it={it} />
                ))}
              </Card>
            </section>
          ))}
          {cursor && (
            <div className="flex justify-center">
              <Button variant="outline" loading={more} onClick={() => void loadMore()}>
                Show older entries
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

/** The entry as a sentence after the actor's name: plain words, with the person or role in bold. */
/** What a year's set-up brought along besides classes: "2 fee plans as drafts, 4 syllabi and 120 questions". */
function carried(a: Record<string, unknown>): string {
  const n = (k: string) => (typeof a[k] === "number" ? (a[k] as number) : 0);
  const parts = [
    n("feePlans") && `${pluralize(n("feePlans"), "fee plan", "fee plans")} as drafts`,
    n("syllabi") && pluralize(n("syllabi"), "syllabus", "syllabi"),
    n("questions") && pluralize(n("questions"), "question", "questions"),
    n("blueprints") && pluralize(n("blueprints"), "paper blueprint", "paper blueprints"),
  ].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

function sentence(it: AuditEntryView): React.ReactNode {
  const a = asObj(it.after);
  const who = it.subject ? <b className="font-semibold">{it.subject}</b> : "someone";
  const role = typeof a.role === "string" ? <b className="font-semibold">{a.role}</b> : null;
  switch (it.action) {
    case "auth.sign_in":
      return <>signed in {typeof a.method === "string" ? (METHODS[a.method] ?? "") : ""}</>;
    case "auth.password_changed":
      return a.with === "sms_code" ? "set a new password with an SMS code (forgot the old one)" : "changed their password";
    case "auth.password_set":
      return "set a password";
    case "auth.password_reset": {
      if (a.elsewhere) return <>reset {who}&apos;s password at another school they use, which signed them out here</>;
      const others = typeof a.otherSchools === "number" ? a.otherSchools : 0;
      return (
        <>
          gave {who} a temporary password{others > 0 && <>, which also signed them out at {pluralize(others, "other school")}</>}
        </>
      );
    }
    case "role.create":
      return <>created the role {who}</>;
    case "role.update":
      return <>edited the role {who}</>;
    case "role.permissions":
      return <>changed what {who} can do</>;
    case "role.delete":
      return <>deleted the role {who}</>;
    case "member.add":
      return (
        <>
          gave {who} access{role && <> as {role}</>}
        </>
      );
    case "member.role":
      return (
        <>
          changed {who}&apos;s role{role && <> to {role}</>}
        </>
      );
    case "member.status":
      return a.status === "suspended" ? <>suspended {who}</> : <>restored access for {who}</>;
    case "member.sign_out":
      return <>signed {who} out on every device</>;
    case "member.password":
      return <>set a new password for {who}</>;
    case "school.profile": {
      const fields = Array.isArray(a.fields) ? a.fields.filter((f): f is ProfileField => typeof f === "string" && f in PROFILE_FIELDS) : [];
      return <>changed the school profile{fields.length > 0 && <>: {fields.map((f) => PROFILE_FIELDS[f]).join(", ")}</>}</>;
    }
    case "school.logo":
      return a.logo ? (asObj(it.before).logo ? "changed the school's logo" : "added the school's logo") : "removed the school's logo";
    case "school.create":
      return "set up the school";
    case "school.update":
      return "changed the school's details";
    case "school.status":
      return (
        <>
          changed the school&apos;s status to{" "}
          {typeof a.status === "string" ? (SCHOOL_STATUS_LABEL[a.status as SchoolStatus] ?? a.status).toLowerCase() : "something else"}
          {typeof a.reason === "string" && <> ({a.reason})</>}
        </>
      );
    case "school.plan":
      return typeof a.plan === "string" ? <>moved the school to the {a.plan} plan</> : "changed the school's plan";
    case "team.sign_in_code":
      return a.signInCode ? "turned on the code after the password for the admin panel" : "turned off the code after the password for the admin panel";
    case "team.idle": {
      const was = asObj(it.before).idleMinutes;
      return (
        <>
          changed the panel to sign staff out after {typeof a.idleMinutes === "number" ? idleLabel(a.idleMinutes) : "a while"} without use
          {typeof was === "number" && <> (was {idleLabel(was)})</>}
        </>
      );
    }
    default: {
      const people = schoolSentence(it, who, a, asObj(it.before));
      if (people) return people;
      const what = AUDIT_ACTIONS[it.action] ?? it.action;
      return (
        <>
          {what.charAt(0).toLowerCase() + what.slice(1)} {it.subject && who}
        </>
      );
    }
  }
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** Sentences for the school's own records: classes, students, parents, staff, certificates and years. */
function schoolSentence(it: AuditEntryView, who: React.ReactNode, a: Obj, b: Obj): React.ReactNode {
  const cls = str(a.class);
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  switch (it.action) {
    case "student.admit":
      return (
        <>
          admitted {who}
          {cls && <> into {cls}</>}
          {str(a.year) && <> for {str(a.year)}</>}
          {str(a.admissionNo) && <> as {str(a.admissionNo)}</>}
        </>
      );
    case "student.update":
      return str(a.via) ? <>corrected {who}&apos;s details at a parent&apos;s request</> : <>edited {who}&apos;s details</>;
    case "student.move":
      return (
        <>
          moved {who}
          {cls && <> to {cls}</>}
          {str(a.year) && <> for {str(a.year)}</>}
        </>
      );
    case "student.status":
      return a.status === "active" ? <>admitted {who} again</> : <>marked {who} as having left</>;
    case "student.photo":
      return a.photo === false ? <>removed {who}&apos;s photo</> : <>changed {who}&apos;s photo</>;
    case "student.sign_in_given":
      return <>gave {who} their own app sign-in</>;
    case "student.sign_in_password":
      return <>set a new app password for {who}</>;
    case "student.sign_in_off":
      return <>switched off {who}&apos;s app sign-in</>;
    case "student.document_add": {
      const kind = DOCUMENT_KINDS[a.kind as keyof typeof DOCUMENT_KINDS];
      return (
        <>
          added {kind ? kind.toLowerCase() : "a document"} to {who}&apos;s papers
        </>
      );
    }
    case "student.document_remove":
      return <>removed a document from {who}&apos;s papers</>;
    case "student.import":
    case "staff.import":
      return (
        <>
          imported {plural(num(a.imported), it.action === "student.import" ? "student" : "person", it.action === "student.import" ? "students" : "people")} from{" "}
          {who}
        </>
      );
    case "guardian.link": {
      const rel = RELATION_LABEL[a.relation as keyof typeof RELATION_LABEL]?.toLowerCase() ?? "parent";
      return (
        <>
          linked themselves to {who} in the app as {rel}
          {str(a.confirmedBy) ? <>, with the code sent to {str(a.confirmedBy)}</> : null}
        </>
      );
    }
    case "guardian.add":
    case "guardian.update":
    case "guardian.remove": {
      const g = str(a.guardian) ?? str(b.guardian) ?? "a parent";
      const rel = RELATION_LABEL[(a.relation ?? b.relation) as keyof typeof RELATION_LABEL]?.toLowerCase();
      if (it.action === "guardian.add")
        return (
          <>
            added {g} as {who}&apos;s {rel ?? "parent"}
          </>
        );
      if (it.action === "guardian.remove")
        return (
          <>
            removed {g} from {who}&apos;s parents
          </>
        );
      return (
        <>
          changed {g}&apos;s details as {who}&apos;s {rel ?? "parent"}
        </>
      );
    }
    case "guardian.phone":
      return (
        <>
          changed {who}&apos;s mobile number{str(b.phoneEnding) && <> from one ending {str(b.phoneEnding)}</>} to one ending{" "}
          {str(a.phoneEnding) ?? "in new digits"}
          {num(a.devices) > 0 && <>, which signed out {plural(num(a.devices), "phone", "phones")}</>}
        </>
      );
    case "guardian.leavers": {
      const keep = (d: unknown) => (num(d) === 0 ? "no time" : leaverDaysLabel(num(d)));
      return (
        <>
          set how long parents keep past records after a child leaves to {keep(a.days)}
          {b.days !== undefined && <> (was {keep(b.days)})</>}
        </>
      );
    }
    case "guardian.sign_out":
      return (
        <>
          signed {who} out of the app{num(a.devices) > 0 && <> on {plural(num(a.devices), "phone", "phones")}</>}
        </>
      );
    case "staff.add":
      return (
        <>
          added {who} to the staff{str(a.role) && <> as {str(a.role)}</>}
        </>
      );
    case "staff.update":
      return <>edited {who}&apos;s staff profile</>;
    case "staff.photo":
      return <>changed {who}&apos;s photo</>;
    case "certificate.issue":
    case "certificate.cancel": {
      const kind = CERTIFICATE_LABEL[a.kind as CertificateKind]?.toLowerCase() ?? "certificate";
      return (
        <>
          {it.action === "certificate.issue" ? "issued" : "cancelled"} a {kind}
          {str(a.number) && <> ({str(a.number)})</>} for {who}
        </>
      );
    }
    case "class.quick_setup":
      return <>set up the classes for {who} in one go</>;
    case "class.create":
      return <>added the class {who}</>;
    case "class.update":
      if (b.periodAttendance !== a.periodAttendance && b.name === a.name && b.position === a.position)
        return a.periodAttendance ? <>set {who} to take attendance every period</> : <>set {who} to take attendance once a day</>;
      return <>edited the class {who}</>;
    case "class.reorder":
      return <>changed the order of {who}</>;
    case "class.delete":
      return <>deleted the class {who}</>;
    case "class.subjects":
      return <>changed the subjects {who} studies</>;
    case "section.create":
      return <>added the section {who}</>;
    case "section.update":
      return <>edited the section {who}</>;
    case "section.delete":
      return <>deleted the section {who}</>;
    case "subject.create":
      return <>added the subject {who}</>;
    case "subject.update":
      return <>edited the subject {who}</>;
    case "subject.delete":
      return <>deleted the subject {who}</>;
    case "assignment.class_teacher":
      return str(a.classTeacher) ? (
        <>
          made {str(a.classTeacher)} class teacher of {who}
        </>
      ) : (
        <>removed the class teacher of {who}</>
      );
    case "assignment.subject_teacher":
      return str(a.teacher) ? (
        <>
          gave {who} to {str(a.teacher)}
        </>
      ) : (
        <>removed the teacher of {who}</>
      );
    case "session.create":
      return <>created the academic year {who}</>;
    case "session.prepare":
      return (
        <>
          set up {who}
          {str(a.from) && <> from {str(a.from)}</>}
          {carried(a) && <>, with {carried(a)}</>}
        </>
      );
    case "session.rollover_decide":
      return <>made year-end decisions in {who}</>;
    case "session.rollover":
      return <>closed the year; {who} is now the current year</>;
    case "notice.create":
      return <>wrote the notice {who}</>;
    case "notice.update":
      return <>edited the notice {who}</>;
    case "notice.send":
      return (
        <>
          sent {a.scheduled ? "the scheduled notice" : "the notice"} {who}
          {str(a.audience) && <> to {str(a.audience)}</>}
          {typeof a.recipients === "number" && <> ({plural(a.recipients, "person", "people")})</>}
        </>
      );
    case "notice.schedule":
      return (
        <>
          scheduled the notice {who}
          {str(a.sendAt) && <> for {formatDateTime(str(a.sendAt)!)}</>}
        </>
      );
    case "notice.cancel":
      return str(a.reason) ? (
        <>
          couldn&apos;t send {who} at its time ({str(a.reason)}); it is a draft again
        </>
      ) : (
        <>cancelled the scheduled notice {who}</>
      );
    case "notice.delete":
      return <>deleted the draft notice {who}</>;
    case "school.notify":
      return <>changed when notices also go by SMS and WhatsApp</>;
    case "bells.create":
      return (
        <>
          set up the wing {who}
          {typeof a.periods === "number" && <> with {plural(a.periods, "period")} a day</>}
          {str(a.days) && <> on {str(a.days)}</>}
        </>
      );
    case "bells.update":
      return <>changed the bell timings of {who}</>;
    case "bells.delete":
      return <>removed the wing {who}</>;
    case "timetable.set":
      return (
        <>
          set {who} to {str(a.period) ?? "a period"}
          {str(b.period) && <> (was {str(b.period)})</>}
        </>
      );
    case "timetable.clear":
      return (
        <>
          cleared {who}
          {str(b.period) && <> (was {str(b.period)})</>}
        </>
      );
    case "timetable.copy":
      return (
        <>
          copied {who}&apos;s {str(a.from) ?? "day"} to {str(a.to) ?? "other days"}
          {typeof a.periods === "number" && <> ({plural(a.periods, "period")})</>}
        </>
      );
    case "holiday.create":
      return (
        <>
          added the holiday {who}
          {str(a.from) && <> ({holidayDates(str(a.from)!, str(a.to))})</>}
          {str(a.for) && str(a.for) !== "Whole school" && <> for {str(a.for)}</>}
        </>
      );
    case "holiday.update":
      return <>changed the holiday {who}</>;
    case "holiday.delete":
      return (
        <>
          removed the holiday {who}
          {str(b.from) && <> ({holidayDates(str(b.from)!, str(b.to))})</>}
        </>
      );
    case "timetable.cover.away":
      return (
        <>
          marked a teacher away: {who}
          {str(a.reason) && <> ({str(a.reason)})</>}
          {str(a.covered) && <>, {str(a.covered)} covered</>}
          {num(a.told) > 0 && <>, telling {plural(num(a.told), "colleague")}</>}
        </>
      );
    case "timetable.cover.update": {
      const parts = [...(num(a.changed) > 0 ? [plural(num(a.changed), "change")] : []), ...(str(a.covered) ? [`now ${str(a.covered)} covered`] : [])];
      return (
        <>
          changed the cover for {who}
          {parts.length > 0 && <>: {parts.join(", ")}</>}
          {num(a.told) > 0 && <>, telling {plural(num(a.told), "colleague")}</>}
        </>
      );
    }
    case "timetable.cover.remove":
      return (
        <>
          called off the cover for {who}: in after all
          {num(a.told) > 0 && <>, telling {plural(num(a.told), "colleague")}</>}
        </>
      );
    case "calendar.event.create":
      return (
        <>
          added {who} to the calendar
          {str(a.from) && (
            <>
              {" "}
              ({holidayDates(str(a.from)!, str(a.to))}
              {str(a.time) && str(a.time) !== "all day" && <>, {str(a.time)}</>})
            </>
          )}
          {str(a.for) && <> for {str(a.for)}</>}
          {num(a.told) > 0 && <>, telling {plural(num(a.told), "person", "people")}</>}
        </>
      );
    case "calendar.event.update": {
      const parts = [
        ...("title" in a ? [`renamed from ${str(b.title)}`] : []),
        ...("from" in a ? [`moved from ${holidayDates(str(b.from)!, str(b.to))} to ${holidayDates(str(a.from)!, str(a.to))}`] : []),
        ...("time" in a ? [`now ${str(a.time)}`] : []),
        ...("place" in a ? [str(a.place) ? `now at ${str(a.place)}` : "with no place"] : []),
        ...("for" in a ? [`now for ${str(a.for)}`] : []),
      ];
      return (
        <>
          changed {who} on the calendar{parts.length ? `: ${parts.join(", ")}` : " (its details)"}
          {num(a.told) > 0 && <>, telling {plural(num(a.told), "person", "people")}</>}
        </>
      );
    }
    case "calendar.event.remove":
      return (
        <>
          {num(a.told) > 0 ? "called off" : "removed"} {who}
          {str(b.from) && <> ({holidayDates(str(b.from)!, str(b.to))})</>}
          {num(a.told) > 0 ? <>, telling {plural(num(a.told), "person", "people")}</> : " from the calendar"}
        </>
      );
    case "attendance.correct":
      return b.register === "Not marked" ? <>marked the register for {who} afterwards</> : <>corrected the register for {who}</>;
    case "attendance.period_correct":
      return b.roll === "Not taken" ? <>took the roll for {who} afterwards</> : <>corrected the roll for {who}</>;
    case "syllabus.create":
      return (
        <>
          wrote the syllabus for {who}
          {typeof a.chapters === "number" && <> ({plural(a.chapters, "chapter")})</>}
        </>
      );
    case "syllabus.update":
      return <>changed the syllabus for {who}</>;
    case "syllabus.adopt":
      return (
        <>
          {it.before ? "replaced" : "set"} the syllabus for {who} from {str(a.template) ? <b className="font-semibold">{str(a.template)}</b> : "a template"}
        </>
      );
    case "syllabus.delete":
      return <>removed the syllabus for {who}</>;
    case "lesson.delete":
      return (
        <>
          removed {str(b.teacher) ? <>{str(b.teacher)}&apos;s</> : "a"} lesson in {who}
          {str(b.date) && <> on {shortDate.format(new Date(`${str(b.date)}T00:00:00Z`))}</>}
          {typeof b.period === "number" && <>, period {b.period}</>}
        </>
      );
    case "homework.create":
      if (a.kind === "note") return <>posted a note for {who}</>;
      if (a.kind === "classwork") return <>posted classwork for {who}</>;
      return <>set homework for {who}</>;
    case "diary.settings": {
      const at = "digestAt" in a ? a.digestAt : undefined;
      const parts = [
        ...(at === undefined ? [] : [typeof at === "string" ? `go out once a day at ${clockLabel(at)}` : "go out as soon as something is posted"]),
        ...(typeof a.askSeen === "boolean" ? [a.askSeen ? "ask parents to tap Seen" : "stop asking parents to tap Seen"] : []),
      ];
      return <>changed the diary to {parts.join(" and to ") || "its settings"}</>;
    }
    case "homework.delete":
      return <>removed homework for {who}</>;
    case "exam.create":
      return (
        <>
          added the exam {who}
          {num(a.weight) > 0 && <>, counting {num(a.weight)}% towards the year</>}
        </>
      );
    case "exam.update": {
      const renamed = str(b.name) && str(a.name);
      const weighed = typeof a.weight === "number";
      return (
        <>
          {renamed ? (
            <>
              renamed the exam <b className="font-semibold">{str(b.name)}</b> to {who}
            </>
          ) : (
            <>changed the exam {who}</>
          )}
          {weighed && (
            <>
              {renamed ? " and set it" : ", setting it"} to count {num(a.weight)}% towards the year
            </>
          )}
        </>
      );
    }
    case "exam.delete":
      return <>removed the exam {who}</>;
    case "exam.datesheet":
      return (
        <>
          {str(b.papers) ? "changed" : "made"} the date sheet for {who}
        </>
      );
    case "exam.datesheet_send":
      return (
        <>
          sent the date sheet for {who} to {plural(num(a.people), "person", "people")}
          {num(a.classes) > 0 && <> in {plural(num(a.classes), "class", "classes")}</>}
        </>
      );
    case "marks.return":
      return (
        <>
          sent back the mark sheet for {who}
          {str(a.note) && <>: &ldquo;{str(a.note)}&rdquo;</>}
        </>
      );
    case "marks.change": {
      // the subject reads "Half-yearly · 6 A Mathematics · Aarav Gupta"
      const [exam, sheet, pupil] = (it.subject ?? "").split(" · ");
      const from = <b className="font-semibold">{str(b.mark) ?? "nothing"}</b>;
      const to = <b className="font-semibold">{str(a.mark) ?? "nothing"}</b>;
      return pupil ? (
        <>
          changed <b className="font-semibold">{pupil}</b>&apos;s mark in {exam} {sheet} from {from} to {to}, after the results went out
        </>
      ) : (
        <>
          changed a published mark in {who} from {from} to {to}
        </>
      );
    }
    case "results.publish":
      return (
        <>
          published the results of {who}
          {num(a.students) > 0 && <> to the families of {plural(num(a.students), "student")}</>}
        </>
      );
    case "grading.update":
      return <>changed the grading scale {who}</>;
    case "tests.create":
      return (
        <>
          set the class test {who}
          {str(a.date) && <> for {shortDate.format(new Date(`${str(a.date)}T00:00:00Z`))}</>}
          {num(a.maxMarks) > 0 && <>, out of {num(a.maxMarks)}</>}
        </>
      );
    case "tests.update": {
      const day = (v: unknown) => (str(v) ? shortDate.format(new Date(`${str(v)}T00:00:00Z`)) : "none");
      const parts = [
        ...("name" in a ? [`renamed from ${str(b.name)}`] : []),
        ...("date" in a ? [`moved from ${day(b.date)} to ${day(a.date)}`] : []),
        ...("maxMarks" in a ? [`out of ${num(a.maxMarks)} (was ${num(b.maxMarks)})`] : []),
        ...("passMarks" in a ? [a.passMarks == null ? "no pass mark" : `pass mark ${num(a.passMarks)}`] : []),
        ...("syllabus" in a ? ["what it covers changed"] : []),
      ];
      return (
        <>
          changed the class test {who}
          {parts.length > 0 && <>: {parts.join(", ")}</>}
        </>
      );
    }
    case "tests.remove":
      return <>removed the class test {who}</>;
    case "tests.publish":
      return (
        <>
          sent the marks of {who} to families
          {num(a.students) > 0 && <> of {plural(num(a.students), "student")}</>}
          {typeof a.average === "number" && <> (class average {num(a.average)})</>}
        </>
      );
    case "tests.settings":
      return <>changed class tests so that {str(a.results) ?? "marks go out another way"}</>;
    default:
      return feesSentence(it, who, a, b) ?? requestSentence(it, who, a) ?? privacySentence(it, who, a);
  }
}

const KIND_NOUN: Record<string, string> = {
  [DATA_REQUEST_KINDS.copy.label]: "a copy of their data",
  [DATA_REQUEST_KINDS.correct.label]: "a correction",
  [DATA_REQUEST_KINDS.erase.label]: "deletion of their data",
};

/** Families' requests about their data, and the privacy contact. */
function privacySentence(it: AuditEntryView, who: React.ReactNode, a: Obj): React.ReactNode {
  const kind = KIND_NOUN[str(a.kind) ?? ""] ?? "something";
  const quote = (v: unknown) => str(v) && <>: &ldquo;{str(v)}&rdquo;</>;
  switch (it.action) {
    case "privacy.contact":
      return str(a.name) ? (
        <>
          named <b className="font-semibold">{str(a.name)}</b> as the privacy contact in the notice
        </>
      ) : (
        <>made the school office the privacy contact in the notice</>
      );
    case "privacy.request":
      return (
        <>
          {a.byFamily === true ? "asked for" : "recorded a family's request for"} {kind} about {who}
          {quote(a.details)}
        </>
      );
    case "privacy.answer":
      return (
        <>
          answered the request about {who}
          {quote(a.reply)}
        </>
      );
    case "privacy.decline":
      return (
        <>
          declined a request for {kind} about {who}
          {quote(a.reply)}
        </>
      );
    case "privacy.copy":
      return <>made a copy of {who}&apos;s data for the family</>;
    case "privacy.erase":
      return (
        <>
          deleted the details of {who}
          {num(a.parentsRemoved) > 0 && <>, and the app access of {num(a.parentsRemoved) === 1 ? "1 parent" : `${num(a.parentsRemoved)} parents`}</>}
        </>
      );
    default:
      return null;
  }
}

/** Parents' requests decided by the school, and what the school takes. */
function requestSentence(it: AuditEntryView, who: React.ReactNode, a: Obj): React.ReactNode {
  const day = (v: unknown) => (str(v) ? shortDate.format(new Date(`${str(v)}T00:00:00Z`)) : null);
  const quote = str(a.note) && <>: &ldquo;{str(a.note)}&rdquo;</>;
  switch (it.action) {
    case "request.approve":
      return (
        <>
          approved the {who}
          {str(a.from) && (
            <>
              , away {a.from === a.to ? day(a.from) : `${day(a.from)} to ${day(a.to)}`}
              {str(a.absentToLeave) && <> (absences on {str(a.absentToLeave)} now show as Leave)</>}
            </>
          )}
          {str(a.meetingAt) && <>, meeting on {str(a.meetingAt)}</>}
          {str(a.field) && str(a.value) && (
            <>
              , {str(a.field)!.toLowerCase()} now{" "}
              {/^\d{4}-\d{2}-\d{2}$/.test(str(a.value)!) ? fullDay.format(new Date(`${str(a.value)}T00:00:00Z`)) : str(a.value)}
            </>
          )}
          {quote}
        </>
      );
    case "request.reject":
      return (
        <>
          turned down the {who}
          {quote}
        </>
      );
    case "request.resolve":
      return (
        <>
          closed the {who}
          {quote}
        </>
      );
    case "requests.settings": {
      const parts = [
        ...(str(a.kinds) ? [`parents can ask for: ${str(a.kinds)}`] : []),
        ...("remindAfterHours" in a
          ? [
              typeof a.remindAfterHours === "number"
                ? `a waiting request reminds its handler after ${a.remindAfterHours} hours`
                : "no reminders for waiting requests",
            ]
          : []),
      ];
      return <>changed parent requests: {parts.join("; ") || "its settings"}</>;
    }
    default:
      return null;
  }
}

/** Fee changes, in words: money taken, cancelled or let go, and the set-up. */
function feesSentence(it: AuditEntryView, who: React.ReactNode, a: Obj, b: Obj): React.ReactNode {
  const money = (v: unknown) => <b className="font-semibold">{rupees(num(v))}</b>;
  const quote = (v: unknown) => str(v) && <>: &ldquo;{str(v)}&rdquo;</>;
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  switch (it.action) {
    case "fees.receipt":
      return (
        <>
          {a.source === "online" ? (
            <>
              paid {money(a.amount)} online for {who}
            </>
          ) : (
            <>
              took {money(a.amount)} for {who}
              {str(a.mode) && <> by {str(a.mode)!.toLowerCase()}</>}
            </>
          )}
          {str(a.number) && <>, receipt {str(a.number)}</>}
        </>
      );
    case "fees.receipt_cancel":
      return (
        <>
          cancelled receipt {str(a.number) ?? ""} of {money(a.amount)} for {who}
          {quote(a.reason)}
        </>
      );
    case "fees.fine_waive":
      return (
        <>
          let go of a {money(a.amount)} late fine on {who}&apos;s {str(a.instalment) ?? "fees"}
          {quote(a.reason)}
        </>
      );
    case "fees.student_heads":
      return (
        <>
          changed the added fees for {who}
          {str(a.heads) && a.heads !== "none" ? <> to {str(a.heads)}</> : <>, taking them all off</>}
        </>
      );
    case "fees.student_concessions":
      return (
        <>
          {a.concessions === "none" ? (
            <>took the concessions off for {who}</>
          ) : (
            <>
              gave {who} {str(a.concessions)}
            </>
          )}
          {quote(a.note)}
        </>
      );
    case "fees.follow_up":
      return (
        <>
          noted a call with {who}&apos;s family
          {str(a.promisedOn) && <>, who promised to pay by {shortDate.format(new Date(`${str(a.promisedOn)}T00:00:00Z`))}</>}
          {quote(a.note)}
        </>
      );
    case "fees.remind":
      return (
        <>
          sent fee reminders to {n(num(a.families), "parent")} of {n(num(a.students), "student")}
          {str(a.amount) && <>, for {str(a.amount)} in all</>}
        </>
      );
    case "fees.plan_save":
      return (
        <>
          saved the fee plan for {who}
          {num(a.instalments) > 0 && (
            <>
              : {n(num(a.instalments), "instalment")}, {money(a.total)} in all
            </>
          )}
        </>
      );
    case "fees.plan_publish":
      return <>published the fee plan for {who}, so families see it</>;
    case "fees.plan_unpublish":
      return <>took the fee plan for {who} back to draft</>;
    case "fees.plan_copy":
      return (
        <>
          copied {who}&apos;s fee plan{str(a.to) && <> to {str(a.to)}</>}
        </>
      );
    case "fees.plan_delete":
      return <>deleted the fee plan for {who}</>;
    case "fees.head_create":
      return <>added the fee head {who}</>;
    case "fees.head_update":
      return str(b.name) && b.name !== it.subject ? (
        <>
          renamed the fee head <b className="font-semibold">{str(b.name)}</b> to {who}
        </>
      ) : (
        <>changed the fee head {who}</>
      );
    case "fees.head_archive":
      return <>archived the fee head {who}</>;
    case "fees.head_restore":
      return <>brought back the fee head {who}</>;
    case "fees.head_delete":
      return <>deleted the fee head {who}</>;
    case "fees.concession_create":
      return (
        <>
          added the concession {who}
          {typeof a.value === "number" && <> ({a.mode === "percent" ? `${a.value}%` : rupees(a.value)} off)</>}
        </>
      );
    case "fees.concession_update":
      return <>changed the concession {who}</>;
    case "fees.concession_archive":
      return <>archived the concession {who}</>;
    case "fees.concession_delete":
      return <>deleted the concession {who}</>;
    case "fees.settings":
      return <>changed the fee settings</>;
    case "fees.gateway":
      return a.provider === "off" ? (
        <>turned off paying fees online</>
      ) : a.provider === "test" ? (
        <>turned on the test payment gateway</>
      ) : (
        <>set up Razorpay for paying fees online{a.secretChanged === true && <>, with new keys</>}</>
      );
    default:
      return null;
  }
}

const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const holidayDates = (from: string, to: string | null) => {
  const f = shortDate.format(new Date(`${from}T00:00:00Z`));
  return to && to !== from ? `${f} to ${shortDate.format(new Date(`${to}T00:00:00Z`))}` : f;
};

const METHODS: Record<string, string> = {
  password: "with a password",
  password_code: "with a password and an SMS code",
  password_trusted: "with a password, on a computer trusted for the code",
  password_no_mobile: "with a password alone (no mobile number for the code)",
  otp: "with an SMS code",
  student: "as a student",
  switch: "by switching school",
};

function Entry({ it }: { it: AuditEntryView }) {
  const [open, setOpen] = React.useState(false);
  const family = it.action.startsWith("timetable.cover.") ? "cover" : it.action.split(".")[0]!;
  const look = ICONS[family] ?? { icon: KeyRound, tone: "bg-muted text-muted-foreground" };
  const after = asObj(it.after);
  const changes = diff(it);
  const signIn = it.action === "auth.sign_in";

  return (
    <div className="px-4 py-3.5 sm:px-5">
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          <Avatar name={it.actor.name} size={36} />
          <span className={cn("absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full ring-2 ring-card", look.tone)}>
            <look.icon className="size-3" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug">
            <span className="font-semibold">{it.actor.name}</span> <span className="text-muted-foreground [&_b]:text-foreground">{sentence(it)}</span>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="tabular-nums">{formatTime(it.at)}</span>
            {signIn && typeof after.device === "string" && <span>{after.device}</span>}
            {it.ip && <span className="font-mono">{it.ip}</span>}
            {it.actor.type === "platform" && <Badge tone="warning">Support access</Badge>}
          </div>
          {open && changes.length > 0 && (
            <ul className="mt-3 space-y-1.5 rounded-xl border bg-muted/30 p-3 text-[13px]">
              {changes.map((c, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-medium">{c.label}</span>
                  {c.before !== undefined && <span className="rounded bg-danger-soft px-1.5 text-danger line-through decoration-danger/50">{c.before}</span>}
                  {c.after !== undefined && <span className="rounded bg-success-soft px-1.5 text-success">{c.after}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {changes.length > 0 && !signIn && (
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="shrink-0 text-muted-foreground">
            {open ? "Hide" : "Details"} <ChevronDown className={cn("transition", open && "rotate-180")} />
          </Button>
        )}
      </div>
    </div>
  );
}

const SCOPE: Record<string, string> = { all: "All classes", assigned: "Own classes" };
const KEY_LABEL: Record<string, string> = {
  status: "Access",
  role: "Role",
  name: "Name",
  description: "Description",
  color: "Colour",
  permissions: "Permissions",
  existingPerson: "Already had an account",
  passwordSet: "First password set",
  devices: "Devices signed out",
  admissionNo: "Admission no.",
  class: "Class",
  rollNo: "Roll no.",
  guardians: "Parents",
  guardian: "Parent",
  relation: "Relation",
  primary: "Called first",
  classTeacher: "Class teacher",
  teacher: "Teacher",
  employeeNo: "Employee no.",
  leftOn: "Last day",
  newAccounts: "New sign-ins",
  parentLogins: "Parent sign-ins",
  skipped: "Left out",
  detained: "Kept in the same class",
  starts: "Starts on",
  set: "Set on",
  due: "Due on",
  by: "Set by",
};
const VALUE_LABEL: Record<string, string> = { active: "Active", suspended: "Suspended", true: "Yes", false: "No" };

/** A value as words: lists joined, people by name, anything else as it was stored. */
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "None";
  if (Array.isArray(v)) {
    if (!v.length) return "None";
    return v.map((x) => (typeof x === "object" && x ? (str(asObj(x).name) ?? JSON.stringify(x)) : show(x))).join(", ");
  }
  if (typeof v === "object") return JSON.stringify(v);
  return VALUE_LABEL[String(v)] ?? String(v);
};

/** Before and after, as lines a person can read. */
function diff(it: AuditEntryView): { label: string; before?: string; after?: string }[] {
  const b = asObj(it.before);
  const a = asObj(it.after);
  if (it.action === "role.permissions") {
    const pb = asObj(b.permissions);
    const pa = asObj(a.permissions);
    return [...new Set([...Object.keys(pb), ...Object.keys(pa)])].map((k) => ({
      label: permissionInfo(k)?.label ?? k,
      before: k in pb ? (permissionInfo(k)?.assignable ? SCOPE[String(pb[k])] : "On") : undefined,
      after: k in pa ? (permissionInfo(k)?.assignable ? SCOPE[String(pa[k])] : "On") : "Off",
    }));
  }
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => show(b[k]) !== show(a[k]));
  return keys.map((k) => ({
    label: KEY_LABEL[k] ?? k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()),
    before: k in b ? show(b[k]) : undefined,
    after: k in a ? show(a[k]) : undefined,
  }));
}
