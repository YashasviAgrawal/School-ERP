import Link from "next/link";
import { CircleCheck, Inbox } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { schoolList } from "@/server/modules/requests/service";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { RequestList } from "@/components/requests/view";
import { cn } from "@/lib/utils";

export const metadata = { title: "Requests" };

export default async function TeacherRequests({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const R = t.teacher.rq;
  if (!ctx.perms.moduleEnabled("requests"))
    return (
      <div>
        <MobilePageTitle title={t.nav.requests} />
        <EmptyState icon={Inbox} title={t.common.notUsed} description={R.notKept(ctx.school.name)} />
      </div>
    );
  if (!ctx.perms.has("requests.act"))
    return (
      <div>
        <MobilePageTitle title={t.nav.requests} />
        <EmptyState icon={Inbox} title={R.forClassTeachers} description={R.forClassTeachersHint} />
      </div>
    );
  const view = sp.view === "closed" ? "closed" : "open";
  const [rows, open] = await withTeacher((tx) =>
    Promise.all([schoolList(tx, ctx.school.id, ctx.perms, { view }, 100), view === "open" ? Promise.resolve(null) : schoolList(tx, ctx.school.id, ctx.perms, { view: "open" }, 100)]),
  );
  const openCount = (open ?? rows).length;
  return (
    <div className="space-y-4">
      <MobilePageTitle help={{ app: "teacher", topic: "requests" }} title={t.nav.requests} subtitle={R.subtitle} />
      <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
        {[
          { key: "open", label: R.toDo, href: "/teacher/requests", n: openCount },
          { key: "closed", label: R.done, href: "/teacher/requests?view=closed", n: 0 },
        ].map((x) => (
          <Link key={x.key} href={x.href} className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition", view === x.key ? "bg-card shadow-soft" : "text-muted-foreground")}>
            {x.label}
            {x.n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{x.n}</span>}
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <RequestList rows={rows} hrefFor={(id) => `/teacher/requests/${id}`} t={t} />
      ) : view === "open" ? (
        <EmptyState icon={CircleCheck} title={R.caughtUp} description={R.caughtUpHint} />
      ) : (
        <EmptyState icon={Inbox} title={R.nothingYet} description={R.nothingYetHint} />
      )}
    </div>
  );
}
