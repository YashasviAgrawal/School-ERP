import { firstName } from "@/lib/utils";
import Link from "next/link";
import { count, eq, and, isNull } from "drizzle-orm";
import { ArrowRight, GraduationCap, Layers, UserCog, Users } from "lucide-react";
import { PageHeader, StatCard } from "@/components/ui/display";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { withAdmin } from "@/server/context/admin";
import { students, staff } from "@/server/core/people/schema";
import { sections } from "@/server/core/academics/schema";
import { greeting, fmtDate, todayISO } from "@/lib/dates";
import { getSetupChecklist } from "@/server/core/platform/setup";
import { SetupChecklist } from "@/components/admin/setup-checklist";

export default async function AdminDashboard() {
  const data = await withAdmin(async (tx, ctx) => {
    const sid = ctx.school.id;
    const [[st], [sf], [sec]] = await Promise.all([
      tx.select({ n: count() }).from(students).where(and(eq(students.schoolId, sid), eq(students.status, "active"), isNull(students.deletedAt))),
      tx.select({ n: count() }).from(staff).where(and(eq(staff.schoolId, sid), eq(staff.status, "active"), isNull(staff.deletedAt))),
      ctx.session ? tx.select({ n: count() }).from(sections).where(and(eq(sections.schoolId, sid), eq(sections.sessionId, ctx.session.id))) : Promise.resolve([{ n: 0 }]),
    ]);
    const checklist = ctx.school.status === "onboarding" ? await getSetupChecklist(tx, sid, ctx.perms.enabledModules) : null;
    return { ctx, students: st.n, staff: sf.n, sections: sec.n, checklist };
  });
  const { ctx } = data;
  return (
    <>
      <PageHeader
        eyebrow={fmtDate(todayISO(ctx.school.timeZone), "long")}
        title={`${greeting(ctx.school.timeZone)}, ${firstName(ctx.user.name)}`}
        description={`Here's what's happening at ${ctx.school.name} today.`}
      />
      {data.checklist && (
        <SetupChecklist
          schoolName={ctx.school.shortName || ctx.school.name}
          steps={data.checklist.steps}
          requiredDone={data.checklist.requiredDone}
          requiredTotal={data.checklist.requiredTotal}
          canGoLive={data.checklist.canGoLive}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active students" value={data.students.toLocaleString("en-IN")} icon={Users} tone="primary" hint={ctx.session ? `Session ${ctx.session.name}` : "No session yet"} />
        <StatCard label="Staff" value={data.staff} icon={UserCog} tone="info" />
        <StatCard label="Sections" value={data.sections} icon={Layers} tone="success" />
        <StatCard label="Your roles" value={ctx.roles.length} icon={GraduationCap} tone="warning" hint={ctx.roles.map((r) => r.name).join(", ")} />
      </div>
      <Card className="mt-6">
        <CardHeader>
          <div>
            <CardTitle>Quick links</CardTitle>
            <CardDescription>Jump straight to what you do most.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href="/admin/students">Students <ArrowRight /></Link></Button>
          <Button asChild variant="outline"><Link href="/admin/staff">Staff <ArrowRight /></Link></Button>
          <Button asChild variant="outline"><Link href="/admin/roles">Roles & permissions <ArrowRight /></Link></Button>
        </CardContent>
      </Card>
    </>
  );
}
