"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, CalendarClock, Check, ChevronDown, Ellipsis, House, Inbox, NotebookPen, Award, Users, type LucideIcon } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { SchoolMark } from "@/components/shell/logo";
import { brandStyle, cn } from "@/lib/utils";
import { BrandSheet } from "@/components/shell/brand-sheet";
import { selectChildAction } from "@/server/auth/session-actions";
import { teacherSwitchSchoolAction } from "@/server/auth/actions";
import { LangProvider, useT } from "@/lib/i18n/client";
import { translator, type Lang } from "@/lib/i18n";

export type TabItem = { href: string; label: string; icon: LucideIcon; exact?: boolean; badge?: number };
type TabKey = keyof ReturnType<typeof translator>["nav"];
type Tab = Omit<TabItem, "label"> & { label: TabKey };

export function BottomNav({ items }: { items: TabItem[] }) {
  const pathname = usePathname();
  const active = items
    .filter((i) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 mx-auto max-w-[480px] border-t bg-card/90 backdrop-blur-xl">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const on = item.href === active;
          return (
            <li key={item.href}>
              <Link href={item.href} className="relative flex flex-col items-center gap-1 pb-1.5 pt-2.5 text-[11px] font-medium">
                <span className={cn("relative flex h-8 w-14 items-center justify-center rounded-full transition-colors", on ? "bg-primary/12 text-primary" : "text-muted-foreground")}>
                  <item.icon className="size-[22px]" strokeWidth={on ? 2.3 : 1.9} />
                  {!!item.badge && (
                    <span className="absolute right-2 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-4 text-white">
                      {item.badge > 9 ? "9+" : item.badge}
                    </span>
                  )}
                </span>
                <span className={on ? "text-primary" : "text-muted-foreground"}>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Bottom navigation has at most five items; everything else sits under "More". */
const TABS: Record<"teacher" | "family" | "student", Tab[]> = {
  teacher: [
    { href: "/teacher", label: "home", icon: House, exact: true },
    { href: "/teacher/classes", label: "myClasses", icon: Users },
    { href: "/teacher/timetable", label: "timetable", icon: CalendarClock },
    { href: "/teacher/requests", label: "requests", icon: Inbox },
    { href: "/teacher/more", label: "more", icon: Ellipsis },
  ],
  family: [
    { href: "/family", label: "home", icon: House, exact: true },
    { href: "/family/diary", label: "diary", icon: NotebookPen },
    { href: "/family/results", label: "results", icon: Award },
    { href: "/family/requests", label: "requests", icon: Inbox },
    { href: "/family/more", label: "more", icon: Ellipsis },
  ],
  // a student's own login: their homework, timetable and marks (doc: "Same app, read-only")
  student: [
    { href: "/family", label: "home", icon: House, exact: true },
    { href: "/family/diary", label: "diary", icon: NotebookPen },
    { href: "/family/results", label: "results", icon: Award },
    { href: "/family/timetable", label: "timetable", icon: CalendarClock },
    { href: "/family/more", label: "more", icon: Ellipsis },
  ],
};

export function MobileShell({
  brandColor,
  header,
  app,
  badges,
  lang = "en",
  student = false,
  children,
}: {
  brandColor?: string | null;
  header: React.ReactNode;
  app: "teacher" | "family";
  /** the family app opened with a student's own login */
  student?: boolean;
  badges?: Record<string, number>;
  /** the user's own language (doc: "English and Hindi from day one, switchable on the profile screen") */
  lang?: Lang;
  children: React.ReactNode;
}) {
  const t = translator(lang);
  const tabs = TABS[student ? "student" : app].map((tab) => ({ ...tab, label: t.nav[tab.label], badge: badges?.[tab.href] }));
  return (
    <LangProvider lang={lang}>
    <div lang={lang} style={brandStyle(brandColor)} className="bg-canvas min-h-dvh">
      <BrandSheet color={brandColor} />
      <div className="relative mx-auto min-h-dvh max-w-[480px] bg-background shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/0.15)]">
        {header}
        <main className="px-4 pb-28 pt-3 animate-fade-in">{children}</main>
        <BottomNav items={tabs} />
      </div>
    </div>
    </LangProvider>
  );
}

export function BellLink({ href, unread }: { href: string; unread: number }) {
  return (
    <Link href={href} aria-label="Notifications" className="relative flex size-10 items-center justify-center rounded-full transition hover:bg-muted">
      <Bell className="size-5" />
      {unread > 0 && <span className="absolute right-2 top-2 size-2.5 rounded-full bg-danger ring-2 ring-background" />}
    </Link>
  );
}

/* ----------------------------------------------------------------------- */
/* Teacher header with school switcher                                       */
/* ----------------------------------------------------------------------- */

export function TeacherHeader({
  school,
  schools,
  user,
  unread,
}: {
  school: { id: string; name: string; logoUrl: string | null };
  schools: { schoolId: string; schoolName: string; logoUrl: string | null }[];
  user: { name: string; photoUrl: string | null };
  unread: number;
}) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const [pending, start] = React.useTransition();
  const many = schools.length > 1;
  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-background/85 px-4 py-3 backdrop-blur-xl">
      <button
        className={cn("flex min-w-0 flex-1 items-center gap-2.5 text-left", many && "rounded-xl transition hover:bg-muted -m-1 p-1")}
        onClick={() => many && setOpen(true)}
        disabled={!many}
      >
        <SchoolMark name={school.name} logoUrl={school.logoUrl} />
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1 truncate text-sm font-semibold">
            {school.name} {many && <ChevronDown className="size-3.5 text-muted-foreground" />}
          </div>
          <div className="text-xs text-muted-foreground">{t.teacher.appName}</div>
        </div>
      </button>
      <BellLink href="/teacher/notifications" unread={unread} />
      <Link href="/teacher/more" aria-label={t.teacher.profile}>
        <Avatar name={user.name} src={user.photoUrl} size={34} />
      </Link>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom">
          <div className="px-5 pb-4 pt-2">
            <SheetTitle>{t.teacher.switchSchool}</SheetTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t.teacher.switchHint}</p>
            <ul className="mt-4 space-y-2">
              {schools.map((s) => (
                <li key={s.schoolId}>
                  <button
                    disabled={pending}
                    onClick={() => start(async () => void (await teacherSwitchSchoolAction(s.schoolId)))}
                    className={cn("flex w-full items-center gap-3 rounded-xl border p-3 text-left transition hover:bg-muted", s.schoolId === school.id && "border-primary bg-primary/5")}
                  >
                    <SchoolMark name={s.schoolName} logoUrl={s.logoUrl} />
                    <span className="flex-1 font-medium">{s.schoolName}</span>
                    {s.schoolId === school.id && <Check className="size-5 text-primary" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

/* ----------------------------------------------------------------------- */
/* Family header: child bar (sibling switch)                                 */
/* ----------------------------------------------------------------------- */

export type ChildChip = {
  id: string;
  name: string;
  firstName: string;
  photoUrl: string | null;
  classLabel: string | null;
  school: { id: string; name: string; shortName: string | null; logoUrl: string | null };
};

export function ChildBar({
  items,
  selectedId,
  groupBySchool,
  unread,
  title,
}: {
  items: ChildChip[];
  selectedId: string;
  groupBySchool: boolean;
  unread: number;
  title: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = React.useTransition();
  const [optimistic, setOptimistic] = React.useOptimistic(selectedId);
  // On a child's own profile (/family/child/<id>) that child is the one in view, whatever was picked before.
  const routeChild = /^\/family\/child\/([^/]+)/.exec(pathname)?.[1];
  const inView = routeChild && items.some((c) => c.id === routeChild) ? routeChild : null;
  const current = inView ?? optimistic;

  // Opening a sibling's profile also makes them the picked child, so Home and the other tabs follow.
  // (Not while a pick is still navigating, or the old page would claim the selection back.)
  React.useEffect(() => {
    if (!pending && inView && inView !== selectedId) void selectChildAction(inView);
  }, [pending, inView, selectedId]);

  const pick = (id: string) => {
    if (id === current) return;
    start(async () => {
      setOptimistic(id);
      await selectChildAction(id);
      if (inView) router.push(`/family/child/${id}`);
      else router.refresh();
    });
  };

  const schoolsSeen = new Set<string>();
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-xl">
      <div className="flex items-center gap-3 px-4 pt-3">
        <div className="min-w-0 flex-1">{title}</div>
        <BellLink href="/family/notifications" unread={unread} />
      </div>
      <div className={cn("flex gap-2 overflow-x-auto px-4 pb-3 pt-2.5 scrollbar-none transition-opacity", pending && "opacity-70")}>
        {items.map((c) => {
          const on = c.id === current;
          const firstOfSchool = groupBySchool && !schoolsSeen.has(c.school.id);
          schoolsSeen.add(c.school.id);
          return (
            <React.Fragment key={c.id}>
              {firstOfSchool && schoolsSeen.size > 1 && <div className="my-1 w-px shrink-0 bg-border" />}
              <button
                onClick={() => pick(c.id)}
                className={cn(
                  "flex shrink-0 items-center gap-2.5 rounded-2xl border py-1.5 pl-1.5 pr-3.5 text-left transition-all active:scale-[0.97]",
                  on ? "border-primary bg-primary text-primary-foreground shadow-[0_6px_16px_-6px_var(--brand)]" : "bg-card hover:bg-muted",
                )}
              >
                <Avatar name={c.name} src={c.photoUrl} size={34} className={on ? "ring-white/40" : ""} />
                <div className="leading-tight">
                  <div className="text-sm font-semibold">{c.firstName}</div>
                  <div className={cn("text-[11px]", on ? "opacity-85" : "text-muted-foreground")}>
                    {c.classLabel ? t.common.classLabel(c.classLabel) : t.common.notEnrolled}
                    {groupBySchool && ` · ${c.school.shortName ?? c.school.name}`}
                  </div>
                </div>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </header>
  );
}
