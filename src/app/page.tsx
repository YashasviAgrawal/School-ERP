import Link from "next/link";
import {
  ArrowRight,
  Award,
  CalendarCheck,
  CalendarDays,
  Clock,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Lock,
  Megaphone,
  NotebookPen,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
} from "lucide-react";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";

const SURFACES = [
  {
    href: "/admin/login",
    title: "School admin panel",
    who: "Principal, admin & office staff",
    description: "Admissions, classes, timetable, exams, notices and reports — with a setup checklist that walks you through go-live.",
    icon: LayoutDashboard,
    tone: "from-indigo-500 to-violet-500",
  },
  {
    href: "/teacher/login",
    title: "Teacher app",
    who: "Teachers",
    description: "Attendance in under a minute, homework, tests and marks for your own classes only.",
    icon: GraduationCap,
    tone: "from-emerald-500 to-teal-500",
  },
  {
    href: "/family/login",
    title: "Parent & student app",
    who: "Parents and students",
    description: "Today's attendance, homework, notices and results for every child — switch between siblings in one tap.",
    icon: Users,
    tone: "from-amber-500 to-orange-500",
  },
  {
    href: "/platform/login",
    title: "Platform console",
    who: "VPS team",
    description: "Onboard schools, set plans and modules, manage app clients and audited support access.",
    icon: ShieldCheck,
    tone: "from-slate-700 to-slate-900",
  },
];

const FEATURES = [
  { icon: CalendarCheck, title: "Attendance in a minute", text: "Everyone present by default — tap the absentees. Parents are alerted the same day." },
  { icon: NotebookPen, title: "Homework & diary", text: "Teachers post once; parents get one tidy evening digest, grouped by subject." },
  { icon: Award, title: "Results & report cards", text: "One marks pipeline for tests and exams, with verification and board-style report cards." },
  { icon: Megaphone, title: "Notices that land", text: "Send to the whole school, a class or chosen students and see who read and acknowledged." },
  { icon: Inbox, title: "Requests without paperwork", text: "Leave, certificates, meetings — routed to the right person, approved leave updates attendance." },
  { icon: Clock, title: "Clash-free timetable", text: "Build the grid per section; a teacher can never be in two places at once." },
  { icon: CalendarDays, title: "Academic calendar", text: "Holidays, PTMs, tests and exam papers in one calendar for staff and families." },
  { icon: Sparkles, title: "Roles you control", text: "Principal, admin, teacher or your own custom roles — every action is permission-checked." },
];

export default function Home() {
  return (
    <div className="bg-canvas min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/family/login">Parents</Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link href="/teacher/login">Teachers</Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/admin/login">
              School login <ArrowRight />
            </Link>
          </Button>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-5">
        <section className="pt-10 pb-14 text-center sm:pt-16">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border bg-card/70 px-3 py-1 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur">
            <span className="size-1.5 rounded-full bg-success" />
            Built for Indian schools · English &amp; हिन्दी
          </div>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Run your whole school from{" "}
            <span className="bg-gradient-to-r from-[var(--brand)] to-fuchsia-500 bg-clip-text text-transparent">one calm place</span>.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground text-pretty">
            Attendance, homework, results and notices for admins, teachers and parents — every school&apos;s data kept
            strictly apart, every common task three taps away.
          </p>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {SURFACES.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="group relative overflow-hidden rounded-2xl border bg-card p-6 shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lifted"
            >
              <div className="flex items-start gap-4">
                <div className={`flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${s.tone} text-white shadow-lg`}>
                  <s.icon className="size-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{s.who}</p>
                  <h2 className="mt-1 text-lg font-semibold tracking-tight">{s.title}</h2>
                  <p className="mt-1.5 text-sm text-muted-foreground">{s.description}</p>
                </div>
                <ArrowRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-primary" />
              </div>
            </Link>
          ))}
        </section>

        <section className="py-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-semibold tracking-tight">Everything a school day needs</h2>
            <p className="mt-3 text-muted-foreground">Ten modules on one academic spine. Switch on what your school uses.</p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border bg-card/80 p-5 shadow-soft backdrop-blur">
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <f.icon className="size-5" />
                </div>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mb-20 grid gap-4 rounded-3xl border bg-card p-8 shadow-soft sm:grid-cols-3">
          {[
            { icon: Lock, title: "Five layers of isolation", text: "Token scope, tenant context, repository filters, PostgreSQL row-level security and signed file links." },
            { icon: ShieldCheck, title: "Privacy by design", text: "Parents never see other parents' numbers. Every sensitive change is audited." },
            { icon: Smartphone, title: "Fast on any phone", text: "Big tap targets, light pages and installable apps for teachers and parents." },
          ].map((t) => (
            <div key={t.title} className="flex gap-3">
              <t.icon className="mt-0.5 size-5 shrink-0 text-primary" />
              <div>
                <p className="font-semibold">{t.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t.text}</p>
              </div>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t py-8 text-center text-sm text-muted-foreground">
        © {new Date().getFullYear()} VPS School ERP · One platform, many schools
      </footer>
    </div>
  );
}
