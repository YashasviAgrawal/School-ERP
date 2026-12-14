import Link from "next/link";
import { ShieldCheck, Users } from "lucide-react";
import { cn } from "@/lib/utils";

export function RolesTabs({ active, staffCount, roleCount }: { active: "roles" | "people"; staffCount?: number; roleCount?: number }) {
  const tabs = [
    { key: "roles", href: "/admin/roles", label: "Roles", icon: ShieldCheck, count: roleCount },
    { key: "people", href: "/admin/roles/people", label: "Staff access", icon: Users, count: staffCount },
  ] as const;
  return (
    <nav className="mb-6 inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition hover:text-foreground",
            active === t.key && "bg-card text-foreground shadow-soft",
          )}
        >
          <t.icon className="size-4" /> {t.label}
          {t.count != null && <span className="rounded-full bg-muted-foreground/10 px-1.5 text-[11px] tabular-nums">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
