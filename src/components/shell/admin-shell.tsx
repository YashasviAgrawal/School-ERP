"use client";
import * as React from "react";
import { PermissionsProvider } from "./permissions";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Bell,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronsUpDown,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldOff,
  Sun,
  UserRound,
} from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SchoolMark } from "@/components/shell/logo";
import { brandStyle, cn } from "@/lib/utils";
import { BrandSheet } from "@/components/shell/brand-sheet";
import { logoutAction, signOutEverywhereAction } from "@/server/auth/actions";
import { selectSessionAction } from "@/server/auth/session-actions";
import { ADMIN_NAV, visibleNav, type NavGroup } from "./admin-nav";
import { PLATFORM_NAV } from "./platform-nav";

export type ShellProps = {
  surface: "admin" | "platform";
  /** permission keys the person holds (nav is filtered client-side; the server still checks every call) */
  grants: string[];
  modules: string[];
  school: { name: string; logoUrl?: string | null; brandColor?: string | null; subtitle?: string | null };
  user: { name: string; email?: string | null; roleLabel: string; photoUrl?: string | null };
  sessions?: { id: string; name: string; status: string }[];
  sessionId?: string | null;
  unread?: number;
  banner?: React.ReactNode;
  children: React.ReactNode;
};

function isActive(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

function SidebarNav({ nav, onNavigate }: { nav: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  // pick the most specific active item so /admin/students/import doesn't also light up /admin/students
  const all = nav.flatMap((g) => g.items);
  const active = all
    .filter((i) => isActive(pathname, i.href, i.exact))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="space-y-5 px-3 pb-6">
      {nav.map((group, gi) => (
        <div key={gi}>
          {group.label && (
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{group.label}</div>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const on = item.href === active;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                      on ? "bg-primary/10 text-primary" : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className={cn("size-[18px] shrink-0", on ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                    <span className="truncate">{item.label}</span>
                    {on && <span className="ml-auto h-4 w-1 rounded-full bg-primary" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SessionPicker({ sessions, sessionId }: { sessions: { id: string; name: string; status: string }[]; sessionId?: string | null }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const current = sessions.find((s) => s.id === sessionId);
  if (!sessions.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2" loading={pending}>
          <CalendarRange className="text-muted-foreground" />
          <span className="font-semibold">{current?.name ?? "Session"}</span>
          {current?.status === "closed" && <Badge tone="neutral">Closed</Badge>}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Academic session</DropdownMenuLabel>
        {sessions.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onSelect={() =>
              start(async () => {
                await selectSessionAction(s.id);
                router.refresh();
              })
            }
          >
            <span className="flex-1">{s.name}</span>
            <Badge tone={s.status === "current" ? "success" : s.status === "upcoming" ? "info" : "neutral"}>{s.status}</Badge>
            {s.id === sessionId && <Check className="!text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CommandPalette({ nav, open, onOpenChange }: { nav: NavGroup[]; open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-xl overflow-hidden p-0">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 text-muted-foreground" />
            <Command.Input autoFocus placeholder="Search pages, or type a student's name…" className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground" />
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
          </div>
          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            <Command.Empty className="py-10 text-center text-sm text-muted-foreground">No matches. Try a page name like “attendance”.</Command.Empty>
            {nav.map((g, i) => (
              <Command.Group key={i} heading={g.label || "General"}>
                {g.items.map((item) => (
                  <Command.Item
                    key={item.href}
                    value={`${g.label} ${item.label}`}
                    onSelect={() => {
                      onOpenChange(false);
                      router.push(item.href);
                    }}
                    className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm data-[selected=true]:bg-muted"
                  >
                    <item.icon className="size-4 text-muted-foreground" />
                    {item.label}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** Admin panel: auto-logout when idle (doc: "Browser session, auto-logout when idle"). */
function IdleLogout({ surface, minutes = 30 }: { surface: "admin" | "platform"; minutes?: number }) {
  React.useEffect(() => {
    let last = Date.now();
    let warned = false;
    const bump = () => {
      last = Date.now();
      warned = false;
    };
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = setInterval(() => {
      const idle = (Date.now() - last) / 60000;
      if (idle >= minutes) void logoutAction(surface);
      else if (idle >= minutes - 1 && !warned) {
        warned = true;
        toast.warning("You'll be signed out in a minute because you've been away.", { duration: 15000 });
      }
    }, 15000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [surface, minutes]);
  return null;
}

export function AdminShell({ surface, grants, modules, school, user, sessions, sessionId, unread = 0, banner, children }: ShellProps) {
  const nav = React.useMemo(() => visibleNav(surface === "admin" ? ADMIN_NAV : PLATFORM_NAV, grants, modules), [surface, grants, modules]);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const brand = (
    <div className="flex items-center gap-3 px-5 py-5">
      <SchoolMark name={school.name} logoUrl={school.logoUrl} />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-sm font-semibold">{school.name}</div>
        <div className="truncate text-xs text-muted-foreground">{school.subtitle}</div>
      </div>
    </div>
  );

  return (
    <div style={brandStyle(school.brandColor)} className="min-h-dvh bg-background">
      <BrandSheet color={school.brandColor} />
      <IdleLogout surface={surface} />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-sidebar lg:flex">
        {brand}
        <div className="flex-1 overflow-y-auto scrollbar-none">
          <SidebarNav nav={nav} />
        </div>
        <div className="border-t p-3 text-[11px] text-muted-foreground">
          <span className="font-medium">VPS</span> School ERP · v1
        </div>
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          {brand}
          <div className="overflow-y-auto">
            <SidebarNav nav={nav} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-xl sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 w-full max-w-md items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground shadow-soft transition hover:border-primary/40"
          >
            <Search className="size-4" />
            <span className="flex-1 truncate text-left">Search students, staff, pages…</span>
            <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] sm:inline">⌘K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2">
            {sessions && <div className="hidden sm:block"><SessionPicker sessions={sessions} sessionId={sessionId} /></div>}
            {surface === "admin" && (
            <Button asChild variant="ghost" size="icon" className="relative" aria-label="Notifications">
              <Link href={`/${surface}/notifications`}>
                <Bell />
                {unread > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </Link>
            </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-lg p-1 pr-2 transition hover:bg-muted">
                  <Avatar name={user.name} src={user.photoUrl} size={32} />
                  <div className="hidden text-left leading-tight md:block">
                    <div className="text-[13px] font-semibold">{user.name}</div>
                    <div className="text-[11px] text-muted-foreground">{user.roleLabel}</div>
                  </div>
                  <ChevronsUpDown className="hidden size-3.5 text-muted-foreground md:block" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="text-sm font-semibold text-foreground">{user.name}</div>
                  <div className="truncate">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href={`/${surface}/profile`}>
                    <UserRound /> My profile
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
                  {resolvedTheme === "dark" ? <Sun /> : <Moon />} {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void signOutEverywhereAction(surface)}>
                  <ShieldOff /> Sign out of all devices
                </DropdownMenuItem>
                <DropdownMenuItem tone="danger" onSelect={() => void logoutAction(surface)}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        {banner}
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in">
          <PermissionsProvider grants={grants} modules={modules}>
            {children}
          </PermissionsProvider>
        </main>
      </div>
      <CommandPalette nav={nav} open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
