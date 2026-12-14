import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, count, eq, ilike, isNull, or } from "drizzle-orm";
import { ArrowLeft, Eye, Lock, Search } from "lucide-react";
import { withSystem, withTenant } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { liveGrant } from "@/server/core/platform/console";
import { audit } from "@/server/core/audit";
import { classes, enrollments, sections } from "@/server/core/academics/schema";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { staff, students } from "@/server/core/people/schema";
import { users } from "@/server/core/identity/schema";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { StatCard, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { NoAccess } from "@/components/common/states";
import { EndSupportButton } from "@/components/platform/console-forms";
import { SchoolBadge } from "@/components/platform/school-mark";
import { inputClass } from "@/components/ui/input";
import { fmtTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

export const metadata = { title: "Support view" };

export default async function SupportViewPage({ params, searchParams }: { params: Promise<{ grantId: string }>; searchParams: Promise<{ q?: string }> }) {
  const { grantId } = await params;
  const { q = "" } = await searchParams;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.support_access")) return <NoAccess what="support access" back="/platform" />;
  const g = await withSystem((tx) => liveGrant(tx, ctx.user.id, grantId), ctx.user.id);
  if (!g) notFound();
  const { grant, school } = g;

  if (!g.live) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <Lock className="mx-auto size-8 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-semibold">This support session has ended</h1>
        <p className="mt-1 text-sm text-muted-foreground">Open a new session with a reason if you still need access to {school.name}.</p>
        <Link href={`/platform/support?school=${school.id}`} className="mt-5 inline-block text-sm font-medium text-primary hover:underline">
          Open a new session →
        </Link>
      </div>
    );
  }

  // Read the school's data inside ITS tenant scope only (RLS), and log the view.
  const data = await withTenant({ schoolId: school.id, userId: ctx.user.id }, async (tx) => {
    const session = await getCurrentSession(tx, school.id);
    const [[stu], [stf]] = await Promise.all([
      tx.select({ n: count() }).from(students).where(and(eq(students.status, "active"), isNull(students.deletedAt))),
      tx.select({ n: count() }).from(staff).where(and(eq(staff.status, "active"), isNull(staff.deletedAt))),
    ]);
    const secs = session
      ? await tx
          .select({ id: sections.id, name: sections.name, cls: classes.name, short: classes.shortName, ord: classes.displayOrder, n: count(enrollments.id) })
          .from(sections)
          .innerJoin(classes, eq(classes.id, sections.classId))
          .leftJoin(enrollments, and(eq(enrollments.sectionId, sections.id), eq(enrollments.status, "active")))
          .where(eq(sections.sessionId, session.id))
          .groupBy(sections.id, classes.id)
          .orderBy(asc(classes.displayOrder), asc(sections.name))
      : [];
    const found = q
      ? await tx
          .select({ id: students.id, first: students.firstName, last: students.lastName, adm: students.admissionNo, status: students.status, section: sections.name, cls: classes.shortName })
          .from(students)
          .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.status, "active")))
          .leftJoin(sections, eq(sections.id, enrollments.sectionId))
          .leftJoin(classes, eq(classes.id, sections.classId))
          .where(and(isNull(students.deletedAt), or(ilike(students.firstName, `%${q}%`), ilike(students.lastName, `%${q}%`), ilike(students.admissionNo, `%${q}%`))))
          .limit(25)
      : [];
    const team = await tx
      .select({ name: users.name, emp: staff.employeeNo, designation: staff.designation })
      .from(staff)
      .innerJoin(users, eq(users.id, staff.userId))
      .where(and(eq(staff.status, "active"), isNull(staff.deletedAt)))
      .orderBy(asc(staff.employeeNo))
      .limit(50);
    await audit(tx, {
      schoolId: school.id,
      actorId: ctx.user.id,
      actorName: `${ctx.user.name} (VPS support)`,
      surface: "platform",
      action: "support.viewed",
      entity: "support_grant",
      entityId: grant.id,
      summary: q ? `VPS support searched students for “${q}”` : "VPS support viewed the school overview",
    });
    return { session, students: stu.n, staff: stf.n, sections: secs, found, team };
  });

  return (
    <div>
      <div className="sticky top-16 z-20 -mx-4 mb-6 flex items-center gap-3 border-y border-warning/30 bg-warning-soft px-4 py-2.5 text-sm sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <Eye className="size-4 shrink-0 text-warning" />
        <p className="min-w-0 flex-1 truncate">
          <span className="font-semibold">Read-only support access</span> to {school.name} until {fmtTime(grant.expiresAt)} · “{grant.reason}” · every view is logged
        </p>
        <EndSupportButton grantId={grant.id} redirectTo="/platform/support" />
      </div>
      <Link href="/platform/support" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Support access
      </Link>
      <div className="mb-6 flex items-center gap-4">
        <SchoolBadge name={school.shortName || school.name} color={school.brandColor} logoUrl={school.logoUrl} size={52} />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{school.name}</h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{school.code}</span> · Session {data.session?.name ?? "not set"}
          </p>
        </div>
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Active students" value={data.students} />
        <StatCard label="Staff" value={data.staff} tone="info" />
        <StatCard label="Sections" value={data.sections.length} tone="success" />
      </div>

      <Card className="mb-6 p-5">
        <form className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input name="q" defaultValue={q} placeholder="Find a student by name or admission no." className={cn(inputClass, "pl-9")} />
        </form>
        {q && (
          <div className="mt-4">
            {data.found.length ? (
              <Table>
                <THead>
                  <TR>
                    <TH>Student</TH>
                    <TH>Admission no.</TH>
                    <TH>Class</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.found.map((s) => (
                    <TR key={s.id}>
                      <TD className="font-medium">{[s.first, s.last].filter(Boolean).join(" ")}</TD>
                      <TD className="font-mono text-xs">{s.adm}</TD>
                      <TD>{s.cls ? `${s.cls}-${s.section}` : "—"}</TD>
                      <TD>
                        <Badge tone={s.status === "active" ? "success" : "neutral"}>{s.status}</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">No student matches “{q}”.</p>
            )}
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b px-5 py-3 text-sm font-semibold">Sections this session</h2>
          <div className="grid grid-cols-3 gap-2 p-4 sm:grid-cols-4">
            {data.sections.map((s) => (
              <div key={s.id} className="rounded-lg border px-3 py-2">
                <p className="text-sm font-medium">
                  {s.short}-{s.name}
                </p>
                <p className="text-xs text-muted-foreground">{s.n} students</p>
              </div>
            ))}
          </div>
        </Card>
        <Card className="overflow-hidden">
          <h2 className="border-b px-5 py-3 text-sm font-semibold">Staff</h2>
          <ul className="max-h-96 divide-y overflow-y-auto">
            {data.team.map((t) => (
              <li key={t.emp} className="flex items-center justify-between px-5 py-2 text-sm">
                <span>{t.name}</span>
                <span className="text-xs text-muted-foreground">
                  {t.designation} · {t.emp}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
