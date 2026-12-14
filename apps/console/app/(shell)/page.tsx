import Link from "next/link";
import { ArrowRight, Building2 } from "lucide-react";
import { PageHeader } from "@erp/ui";
import { RoadmapGrid } from "@erp/ui/shell";
import { Status } from "@/components/status";
import { ROADMAP } from "@/lib/nav";

export const metadata = { title: "Overview" };

export default function Overview() {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Platform" title="Platform overview" description="Every school on the platform, its plan, its brand and its health, in one place." />

      <section className="relative overflow-hidden rounded-2xl border bg-card p-6 shadow-soft sm:p-8">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-70 [mask-image:radial-gradient(70%_80%_at_100%_0%,black,transparent)]" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="brand-gradient flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-lifted">
              <Building2 className="size-5" />
            </div>
            <div className="max-w-xl">
              <h2 className="text-lg font-semibold tracking-tight">Ready for the first school</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                The data core with its three locks comes first, then sign-in with an authenticator code, then onboarding a school from this console.
              </p>
            </div>
          </div>
          <Link
            href="/schools"
            className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-soft transition hover:brightness-110 sm:self-auto"
          >
            Onboarding <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <Status />

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Coming to the console</h2>
          <p className="text-sm text-muted-foreground">Each card opens the page it will fill.</p>
        </div>
        <RoadmapGrid items={ROADMAP} renderLink={(item, body) => <Link href={item.href!}>{body}</Link>} />
      </section>
    </div>
  );
}
