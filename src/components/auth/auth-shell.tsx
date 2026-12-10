import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Logo, SchoolMark } from "@/components/shell/logo";
import { brandStyle, cn } from "@/lib/utils";

type Branding = { name: string; logoUrl?: string | null; brandColor?: string | null; city?: string | null } | null;

export function AuthShell({
  surface,
  title,
  subtitle,
  school,
  highlights,
  children,
}: {
  surface: string;
  title: string;
  subtitle: string;
  school?: Branding;
  highlights: string[];
  children: React.ReactNode;
}) {
  return (
    <div style={brandStyle(school?.brandColor)} className="bg-canvas min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          {school ? (
            <div className="flex items-center gap-3">
              <SchoolMark name={school.name} logoUrl={school.logoUrl} />
              <div className="leading-tight">
                <div className="text-sm font-semibold">{school.name}</div>
                <div className="text-xs text-muted-foreground">{school.city ?? "Powered by VPS"}</div>
              </div>
            </div>
          ) : (
            <Logo subtitle={surface} />
          )}
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
          <div className="mb-8">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">{surface}</p>
            <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
          </div>
          {children}
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Protected by OTP verification · Your school&apos;s data is never shared with other schools
        </p>
      </div>

      <aside className="relative hidden overflow-hidden lg:block">
        <div className="brand-gradient absolute inset-3 rounded-[28px]">
          <div className="bg-grid absolute inset-0 rounded-[28px] opacity-25 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
          <div className="absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" />
          <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-black/10 blur-3xl" />
          <div className="relative flex h-full flex-col justify-between p-12">
            <div className="flex items-center gap-3">
              {school ? <SchoolMark name={school.name} logoUrl={school.logoUrl} className="size-11 bg-white/15 ring-1 ring-white/30" /> : null}
              <span className="text-sm font-medium opacity-90">{school ? school.name : "VPS School ERP"}</span>
            </div>
            <div className="max-w-md">
              <h2 className="text-4xl font-semibold leading-tight tracking-tight text-balance">
                Everything your school day needs, in one calm place.
              </h2>
              <ul className="mt-8 space-y-3.5">
                {highlights.map((h) => (
                  <li key={h} className="flex items-start gap-3 text-[15px] opacity-95">
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 opacity-90" />
                    {h}
                  </li>
                ))}
              </ul>
            </div>
            <PreviewCard />
          </div>
        </div>
      </aside>
    </div>
  );
}

function PreviewCard() {
  const rows = [
    { label: "Attendance today", value: "94.2%", tone: "bg-emerald-400" },
    { label: "Homework posted", value: "18", tone: "bg-sky-300" },
    { label: "Requests waiting", value: "3", tone: "bg-amber-300" },
  ];
  return (
    <div className="w-full max-w-sm rounded-2xl bg-white/12 p-4 ring-1 ring-white/20 backdrop-blur-md">
      <div className="mb-3 text-xs font-medium uppercase tracking-wider opacity-80">Today</div>
      <div className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2.5 text-sm">
            <span className="flex items-center gap-2">
              <span className={cn("size-2 rounded-full", r.tone)} />
              {r.label}
            </span>
            <span className="font-semibold tabular-nums">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
