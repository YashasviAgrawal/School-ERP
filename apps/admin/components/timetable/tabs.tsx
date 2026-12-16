"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, CalendarHeart, Clock, UsersRound } from "lucide-react";
import { cn } from "@erp/ui";

const TABS = [
  { href: "/timetable", label: "Sections", icon: CalendarClock, exact: true },
  { href: "/timetable/teachers", label: "Teachers", icon: UsersRound },
  { href: "/timetable/bells", label: "Bell timings", icon: Clock },
  { href: "/timetable/holidays", label: "Holidays", icon: CalendarHeart },
];

/** The timetable's four views, one link each, so a view can be bookmarked and shared. */
export function TimetableTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Timetable" className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b px-1">
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
