import Link from "next/link";
import { BookOpen, GraduationCap, History, Layers, Repeat } from "lucide-react";
import { cn } from "@/lib/utils";

type Key = "sessions" | "classes" | "subjects" | "assignments" | "rollover";

const TABS: { key: Key; href: string; label: string; icon: typeof History; permission: string }[] = [
  { key: "sessions", href: "/admin/academics/sessions", label: "Sessions", icon: History, permission: "academics.manage" },
  { key: "classes", href: "/admin/academics/classes", label: "Classes & sections", icon: Layers, permission: "academics.manage" },
  { key: "subjects", href: "/admin/academics/subjects", label: "Subjects", icon: BookOpen, permission: "academics.manage" },
  { key: "assignments", href: "/admin/academics/assignments", label: "Teachers", icon: GraduationCap, permission: "assignments.manage" },
  { key: "rollover", href: "/admin/academics/rollover", label: "Year-end rollover", icon: Repeat, permission: "session.rollover" },
];

/** The academic spine in the order a school sets it up. */
export function AcademicsTabs({ active, can }: { active: Key; can: (key: string) => boolean }) {
  return (
    <nav className="-mx-1 mb-6 overflow-x-auto px-1 scrollbar-none">
      <div className="inline-flex h-10 items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground">
        {TABS.filter((t) => can(t.permission)).map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition hover:text-foreground",
              active === t.key && "bg-card text-foreground shadow-soft",
            )}
          >
            <t.icon className="size-4" /> {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
