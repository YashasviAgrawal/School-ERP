import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { PageHeader } from "@erp/ui";
import { RoadmapGrid } from "@erp/ui/shell";
import { Status } from "@/components/status";
import { ROADMAP } from "@/lib/nav";

export const metadata = { title: "Dashboard" };

export default function Dashboard() {
  const next = [...ROADMAP].sort((a, b) => a.module - b.module);
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Dashboard" title="Welcome to your school's admin panel" description="Everything about the school in one calm place. Features switch on here as they are built." />

      <section className="brand-gradient relative overflow-hidden rounded-2xl p-6 shadow-lifted sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">
              <Sparkles className="size-3.5" /> Foundation ready
            </div>
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">The base is in place</h2>
            <p className="mt-1 text-sm leading-relaxed opacity-90">
              The API, database, background jobs and this panel are connected. Sign-in, roles and the school&apos;s own data arrive next.
            </p>
          </div>
          <Link
            href="/roles"
            className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg bg-white px-4 text-sm font-semibold text-[#3b2fc9] shadow-soft transition hover:bg-white/90 sm:self-auto"
          >
            What&apos;s next <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <Status />

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Coming to this panel</h2>
          <p className="text-sm text-muted-foreground">Each card opens the page it will fill, with what it will do.</p>
        </div>
        <RoadmapGrid items={next} renderLink={(item, body) => <Link href={item.href!}>{body}</Link>} />
      </section>
    </div>
  );
}
