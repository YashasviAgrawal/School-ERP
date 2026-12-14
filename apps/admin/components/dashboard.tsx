"use client";
import Link from "next/link";
import { ArrowRight, History, ShieldCheck, Sparkles, UserCog, UserRound, type LucideIcon } from "lucide-react";
import { PageHeader, firstName } from "@erp/ui";
import { RoadmapGrid } from "@erp/ui/shell";
import type { Permission } from "@erp/contracts";
import { Status } from "@/components/status";
import { greeting } from "@/lib/format";
import { upcomingFor } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { RoleBadge } from "./bits";

const SHORTCUTS: { href: string; title: string; text: string; icon: LucideIcon; permission?: Permission }[] = [
  { href: "/team", title: "Team access", text: "Give staff a role, suspend access, sign out a lost phone.", icon: UserCog, permission: "roles.manage" },
  { href: "/roles", title: "Roles & permissions", text: "Choose what each role can see and do.", icon: ShieldCheck, permission: "roles.manage" },
  { href: "/audit", title: "Audit log", text: "Every sensitive change, who made it and when.", icon: History, permission: "audit.view" },
  { href: "/account", title: "My account", text: "Your password and the devices you're signed in on.", icon: UserRound },
];

export function Dashboard() {
  const { me, can } = useSession();
  if (!me) return null;
  const shortcuts = SHORTCUTS.filter((s) => !s.permission || can(s.permission));
  const upcoming = upcomingFor(can, me.modules);
  const manager = can("roles.manage");

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={me.school.name}
        title={`${greeting()}, ${firstName(me.user.name)}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            You&apos;re signed in as <RoleBadge name={me.role.name} color={me.role.color} />
          </span>
        }
      />

      <section className="brand-gradient relative overflow-hidden rounded-2xl p-6 shadow-lifted sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-xl">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">
              <Sparkles className="size-3.5" /> {manager ? "Team and access" : "Your access"}
            </div>
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{manager ? "Decide who can do what" : "Your panel, set to your role"}</h2>
            <p className="mt-1 text-sm leading-relaxed opacity-90">
              {manager
                ? "Give your office staff their roles, adjust what each role can see, and follow every change in the audit log."
                : "You see the pages your role allows. If something you need is missing, ask your school admin."}
            </p>
          </div>
          <Link
            href={manager ? "/team" : "/account"}
            className="inline-flex h-10 shrink-0 items-center gap-2 self-start rounded-lg bg-white px-4 text-sm font-semibold text-[color-mix(in_oklch,var(--brand)_80%,black)] shadow-soft transition hover:bg-white/90 sm:self-auto"
          >
            {manager ? "Set up team access" : "My account"} <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shortcuts.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="group flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lifted"
          >
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <s.icon className="size-[18px]" />
            </div>
            <div>
              <div className="flex items-center gap-1 font-medium">
                {s.title} <ArrowRight className="size-3.5 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">{s.text}</p>
            </div>
          </Link>
        ))}
      </section>

      {can("settings.manage") && <Status />}

      {upcoming.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Coming to this panel</h2>
            <p className="text-sm text-muted-foreground">Each card opens the page it will fill, with what it will do.</p>
          </div>
          <RoadmapGrid items={upcoming} renderLink={(item, body) => <Link href={item.href!}>{body}</Link>} />
        </section>
      )}
    </div>
  );
}
