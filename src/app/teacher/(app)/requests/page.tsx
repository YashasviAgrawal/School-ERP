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
  if (!ctx.perms.moduleEnabled("requests"))
    return (
      <div>
        <MobilePageTitle title="Requests" />
        <EmptyState icon={Inbox} title="Not used by the school" description={`${ctx.school.name} doesn't take parent requests in the app.`} />
      </div>
    );
  if (!ctx.perms.has("requests.act"))
    return (
      <div>
        <MobilePageTitle title="Requests" />
        <EmptyState icon={Inbox} title="For class teachers" description="Leave applications and other requests from parents go to the class teacher. You aren't a class teacher this session." />
      </div>
    );
  const view = sp.view === "closed" ? "closed" : "open";
  const [rows, open] = await withTeacher((tx) =>
    Promise.all([schoolList(tx, ctx.school.id, ctx.perms, { view }, 100), view === "open" ? Promise.resolve(null) : schoolList(tx, ctx.school.id, ctx.perms, { view: "open" }, 100)]),
  );
  const openCount = (open ?? rows).length;
  return (
    <div className="space-y-4">
      <MobilePageTitle title="Requests" subtitle="From the parents of your class" />
      <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
        {[
          { key: "open", label: "To do", href: "/teacher/requests", n: openCount },
          { key: "closed", label: "Done", href: "/teacher/requests?view=closed", n: 0 },
        ].map((t) => (
          <Link key={t.key} href={t.href} className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition", view === t.key ? "bg-card shadow-soft" : "text-muted-foreground")}>
            {t.label}
            {t.n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{t.n}</span>}
          </Link>
        ))}
      </nav>
      {rows.length ? (
        <RequestList rows={rows} hrefFor={(id) => `/teacher/requests/${id}`} />
      ) : view === "open" ? (
        <EmptyState icon={CircleCheck} title="All caught up" description="When a parent applies for leave or asks something, it lands here and on your phone." />
      ) : (
        <EmptyState icon={Inbox} title="Nothing here yet" description="Requests you've answered show up here." />
      )}
    </div>
  );
}
