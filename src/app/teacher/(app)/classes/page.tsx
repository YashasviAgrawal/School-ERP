import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { sectionCounts } from "@/server/core/people/students";
import { Badge } from "@/components/ui/badge";
import { MobileEmpty, MobilePageTitle } from "@/components/mobile/bits";

export const metadata = { title: "My classes" };

export default async function MyClasses() {
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const C = t.teacher.cls;
  const counts = await withTeacher((tx) => sectionCounts(tx, ctx.school.id, ctx.teaching.map((x) => x.sectionId)));
  return (
    <div>
      <MobilePageTitle help={{ app: "teacher", topic: "classes" }} title={t.nav.myClasses} subtitle={ctx.session ? `${ctx.session.name} · ${C.sections(ctx.teaching.length)}` : undefined} />
      {ctx.teaching.length ? (
        <ul className="grid gap-3">
          {ctx.teaching.map((x) => (
            <li key={x.sectionId}>
              <Link href={`/teacher/classes/${x.sectionId}`} className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-soft transition active:scale-[0.99]">
                <span className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <span className="text-lg font-bold leading-none">{x.label}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold">{x.className}</p>
                    {x.isClassTeacher && <Badge tone="primary">{t.teacher.home.classTeacher}</Badge>}
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Users className="size-3.5" /> {C.students(counts.get(x.sectionId) ?? 0)}
                  </p>
                  {x.subjects.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                      {x.subjects.map((s) => (
                        <span key={s.id} className="inline-flex items-center gap-1.5 text-xs">
                          <span className="size-2 rounded-full" style={{ background: s.color }} /> {s.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <MobileEmpty>{C.noSections}</MobileEmpty>
      )}
    </div>
  );
}
