"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import { ArrowLeft, ChevronRight, ChevronsUpDown, Loader2, LogOut, Menu, Monitor, Moon, Search, Sun, UserRound, type LucideIcon } from "lucide-react";
import { Avatar } from "../components/misc";
import { Button } from "../components/button";
import { Dialog, DialogContent, DialogTitle, Sheet, SheetContent, SheetTitle } from "../components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/dropdown-menu";
import { cn } from "../lib/utils";
import { activeArea, activeItem, areaGroups, areaHome, breadcrumbs, visibleAreas, visibleNav, type NavArea, type NavGroup } from "./nav";

export type ShellUser = { name: string; email?: string | null; roleLabel: string; photoUrl?: string | null };

/** A record found by the search box (a student, a parent, a staff member…), shown above the pages. */
export type SearchHit = { href: string; label: string; hint?: string; badge?: string; icon?: LucideIcon };
export type SearchHitGroup = { label: string; items: SearchHit[] };

/** Open the search box from anywhere on the page (a dashboard's "Find someone", for example). */
export function openShellSearch() {
  window.dispatchEvent(new Event("erp:open-search"));
}

export type AppShellProps = {
  /** the block at the top of the sidebar: a school's mark and name, or the product wordmark */
  brand: React.ReactNode;
  /** a menu in headed groups (the platform console) */
  nav?: NavGroup[];
  /** a menu of areas, each opening its own menu in place of the main one (the admin panel) */
  areas?: NavArea[];
  grants?: string[];
  modules?: string[];
  user?: ShellUser;
  /** extra controls in the top bar, before the user menu (session picker, bell…) */
  actions?: React.ReactNode;
  /** a strip under the top bar (support access, plan limits…) */
  banner?: React.ReactNode;
  footer?: React.ReactNode;
  profileHref?: string;
  onSignOut?: () => void;
  searchPlaceholder?: string;
  /** records to look up as the person types (2+ characters), each group already limited to what they may see */
  searchRecords?: (query: string) => Promise<SearchHitGroup[]>;
  children: React.ReactNode;
};

function SidebarNav({ nav, onNavigate }: { nav: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = activeItem(nav, pathname)?.item.href;
  return (
    <nav className="space-y-5 px-3 pb-6" aria-label="Main">
      {nav.map((group) => (
        <div key={group.label || "main"}>
          {group.label && (
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{group.label}</div>
          )}
          <ul className="space-y-1">
            {group.items.map((item) => {
              const on = item.href === active;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "group flex h-11 items-center gap-3 rounded-2xl px-3 text-[14px] font-medium transition-colors",
                      on ? "bg-primary font-semibold text-primary-foreground" : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon className={cn("size-[18px] shrink-0", on ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
                    <span className="truncate">{item.label}</span>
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

/**
 * The admin panel's menu in two levels. The main menu holds a few plain
 * areas; choosing one with pages of its own slides that area's menu over the
 * main menu, and it stays while the person works there. The back arrow
 * brings the main menu back without leaving the page. On a computer choosing
 * an area also opens its first page; in the phone menu it only opens the
 * area's menu, so the person picks the page.
 */
function AreaNav({ areas, openOnChoose, onNavigate }: { areas: NavArea[]; openOnChoose: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const hit = activeArea(areas, pathname);
  const current = hit?.area.items ? hit.area : undefined;
  // a choice made on this page (back to the main menu, or a peek at an area); moving to another page forgets it
  const [choice, setChoice] = React.useState<{ at: string; area: string | null } | null>(null);
  const chosen = choice && choice.at === pathname ? choice : null;
  const shownKey = chosen ? chosen.area : (current?.key ?? null);
  const shown = areas.find((a) => a.key === shownKey && a.items);
  // the area menu keeps its content while it slides away
  const [kept, setKept] = React.useState<NavArea | undefined>(shown);
  if (shown && shown !== kept) setKept(shown);
  const panel = shown ?? kept;

  const choose = (e: React.MouseEvent, area: NavArea) => {
    if (!area.items) return onNavigate?.();
    // slide its menu in at once; inside that area already (or in the phone menu), stay on this page
    setChoice({ at: pathname, area: area.key });
    if (area.key === current?.key || !openOnChoose) e.preventDefault();
  };

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <nav
        aria-label="Main"
        inert={Boolean(shown)}
        className={cn(
          "absolute inset-0 overflow-y-auto px-3 pb-6 scrollbar-none transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
          shown ? "pointer-events-none -translate-x-1/4 opacity-0" : "translate-x-0 opacity-100",
        )}
      >
        <ul className="space-y-1">
          {areas.map((area) => {
            const on = hit?.area.key === area.key;
            return (
              <li key={area.key}>
                <Link
                  href={areaHome(area)}
                  onClick={(e) => choose(e, area)}
                  aria-current={on ? (area.items ? "true" : "page") : undefined}
                  className={cn(
                    "group flex h-[52px] items-center gap-3 rounded-2xl px-2.5 text-[15px] font-semibold transition-colors",
                    on ? "bg-primary text-primary-foreground" : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                      on ? "bg-white/45 text-primary-foreground" : "bg-muted text-muted-foreground group-hover:bg-card group-hover:text-foreground",
                    )}
                  >
                    <area.icon className="size-[19px]" />
                  </span>
                  <span className="truncate">{area.label}</span>
                  {area.items && <ChevronRight className={cn("ml-auto size-4 shrink-0", on ? "opacity-70" : "opacity-40 group-hover:opacity-70")} />}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div
        inert={!shown}
        aria-hidden={!shown}
        className={cn(
          "absolute inset-0 flex flex-col transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
          shown ? "translate-x-0 opacity-100" : "pointer-events-none translate-x-full opacity-0",
        )}
      >
        {panel && (
          <>
            <div className="px-3">
              <button
                type="button"
                onClick={() => setChoice({ at: pathname, area: null })}
                className="flex h-9 items-center gap-2 rounded-full pl-2.5 pr-3.5 text-[13px] font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <ArrowLeft className="size-4" /> Main menu
              </button>
            </div>
            <div className="px-5 pb-3 pt-3">
              <div className="flex items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                  <panel.icon className="size-[22px]" />
                </span>
                <h2 className="truncate text-xl font-bold tracking-tight">{panel.label}</h2>
              </div>
              {panel.description && <p className="mt-2.5 text-[13px] leading-snug text-muted-foreground">{panel.description}</p>}
            </div>
            <nav aria-label={panel.label} className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 scrollbar-none">
              <ul className="space-y-1">
                {panel.items!.map((item) => {
                  const on = hit?.item?.href === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "group flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-[14.5px] font-medium transition-colors",
                          on ? "bg-primary font-semibold text-primary-foreground" : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <item.icon className={cn("size-[18px] shrink-0", on ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
                        <span className="leading-snug">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </>
        )}
      </div>
    </div>
  );
}

/** Page names first (start of a word beats anywhere), then the group or hint. No loose letter matching: "fee" should not find "Staff". */
function scorePage(_value: string, search: string, keywords?: string[]) {
  const q = search.trim().toLowerCase();
  if (!q) return 1;
  const [label = "", ...rest] = (keywords ?? []).map((k) => k.toLowerCase());
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s&/-]+/).some((w) => w.startsWith(q))) return 0.9;
  if (label.includes(q)) return 0.8;
  if (rest.some((k) => k.includes(q))) return 0.5;
  return 0;
}

function CommandPalette({
  nav,
  open,
  onOpenChange,
  placeholder,
  searchRecords,
}: {
  nav: NavGroup[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
  placeholder: string;
  searchRecords?: (query: string) => Promise<SearchHitGroup[]>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-xl overflow-hidden p-0">
        <DialogTitle className="sr-only">Search</DialogTitle>
        {/* mounted only while open, so each search starts empty */}
        <PaletteBody nav={nav} onOpenChange={onOpenChange} placeholder={placeholder} searchRecords={searchRecords} />
      </DialogContent>
    </Dialog>
  );
}

function PaletteBody({
  nav,
  onOpenChange,
  placeholder,
  searchRecords,
}: {
  nav: NavGroup[];
  onOpenChange: (v: boolean) => void;
  placeholder: string;
  searchRecords?: (query: string) => Promise<SearchHitGroup[]>;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<{ query: string; groups: SearchHitGroup[] } | null>(null);
  const q = query.trim();
  const active = Boolean(searchRecords) && q.length >= 2;

  // look records up a moment after the typing stops; a later query wins
  React.useEffect(() => {
    if (!searchRecords || q.length < 2) return;
    let stale = false;
    const t = setTimeout(() => {
      searchRecords(q)
        .then((groups) => !stale && setFound({ query: q, groups: groups.filter((g) => g.items.length > 0) }))
        .catch(() => !stale && setFound({ query: q, groups: [] }));
    }, 220);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, searchRecords]);

  const looking = active && found?.query !== q;
  const groups = active && found?.query === q ? found.groups : [];
  return (
    <>
        <Command filter={scorePage} className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="size-4 text-muted-foreground" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder={placeholder}
              className="h-13 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
            />
            {looking && <Loader2 aria-label="Searching" className="size-4 animate-spin text-muted-foreground" />}
            <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
          </div>
          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            <Command.Empty className="py-10 text-center text-sm text-muted-foreground">
              {looking
                ? "Searching…"
                : searchRecords
                  ? "No matches. Try a page name, or a name, admission number or mobile number."
                  : "No matches. Try a page name like “attendance”."}
            </Command.Empty>
            {groups.map((g) => (
              <Command.Group key={`found-${g.label}`} heading={g.label}>
                {g.items.map((item) => {
                  const Icon = item.icon ?? UserRound;
                  return (
                    <Command.Item
                      key={item.href}
                      value={`found:${item.href}`}
                      // already matched on the server (a name, a number, a mobile): rank it with the best pages
                      keywords={[q, item.label]}
                      onSelect={() => {
                        onOpenChange(false);
                        router.push(item.href);
                      }}
                      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm data-[selected=true]:bg-muted"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">
                        {item.label}
                        {item.hint && <span className="ml-2 text-xs text-muted-foreground">{item.hint}</span>}
                      </span>
                      {item.badge && <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{item.badge}</span>}
                    </Command.Item>
                  );
                })}
              </Command.Group>
            ))}
            {nav.map((g) => (
              <Command.Group key={g.label || "main"} heading={g.label || "General"}>
                {g.items.map((item) => (
                  <Command.Item
                    key={item.href}
                    value={item.href}
                    keywords={[item.label, g.label, item.hint ?? ""]}
                    onSelect={() => {
                      onOpenChange(false);
                      router.push(item.href);
                    }}
                    className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm data-[selected=true]:bg-muted"
                  >
                    <item.icon className="size-4 text-muted-foreground" />
                    <span className="flex-1">{item.label}</span>
                    {item.hint && <span className="text-xs text-muted-foreground">{item.hint}</span>}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
    </>
  );
}

function Breadcrumbs({ nav }: { nav: NavGroup[] }) {
  const pathname = usePathname();
  const crumbs = breadcrumbs(nav, pathname);
  if (crumbs.length < 2) return null;
  return (
    <ol className="hidden min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground md:flex" aria-label="Breadcrumb">
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 opacity-60" />}
            {c.href && !last ? (
              <Link href={c.href} className="truncate transition hover:text-foreground">
                {c.label}
              </Link>
            ) : (
              <span className={cn("truncate", last && "font-medium text-foreground")} aria-current={last ? "page" : undefined}>
                {c.label}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function ThemeItems() {
  const { theme, setTheme } = useTheme();
  const opts = [
    { key: "light", label: "Light", icon: Sun },
    { key: "dark", label: "Dark", icon: Moon },
    { key: "system", label: "Same as device", icon: Monitor },
  ] as const;
  return (
    <div className="grid grid-cols-3 gap-1 p-1">
      {opts.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => setTheme(o.key)}
          title={o.label}
          aria-pressed={theme === o.key}
          className={cn(
            "flex flex-col items-center gap-1 rounded-md py-2 text-[11px] transition",
            theme === o.key ? "bg-primary/10 text-primary-ink" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <o.icon className="size-4" />
          {o.key === "system" ? "Auto" : o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The frame every admin and console page sits in: a sidebar (headed groups,
 * or areas that open their own menus), a sticky top bar with breadcrumbs,
 * search (Ctrl/⌘ K) and the user menu, and a slide-in menu on phones.
 */
export function AppShell({
  brand,
  nav: groups,
  areas: allAreas,
  grants,
  modules,
  user,
  actions,
  banner,
  footer,
  profileHref,
  onSignOut,
  searchPlaceholder = "Search pages…",
  searchRecords,
  children,
}: AppShellProps) {
  const areas = React.useMemo(() => (allAreas ? visibleAreas(allAreas, grants, modules) : undefined), [allAreas, grants, modules]);
  const nav = React.useMemo(() => (areas ? areaGroups(areas) : visibleNav(groups ?? [], grants, modules)), [areas, groups, grants, modules]);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    const onAsk = () => setPaletteOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("erp:open-search", onAsk);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("erp:open-search", onAsk);
    };
  }, []);

  const menu = (phone: boolean) =>
    areas ? (
      <AreaNav areas={areas} openOnChoose={!phone} onNavigate={phone ? () => setMobileOpen(false) : undefined} />
    ) : (
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-none">
        <SidebarNav nav={nav} onNavigate={phone ? () => setMobileOpen(false) : undefined} />
      </div>
    );

  return (
    <div className="min-h-dvh bg-background">
      <aside className="fixed inset-y-3 left-3 z-30 hidden w-[17.5rem] flex-col overflow-hidden rounded-3xl border border-border/70 bg-sidebar shadow-soft lg:flex">
        <div className="px-5 pb-4 pt-5">{brand}</div>
        {menu(false)}
        {footer && <div className="border-t px-5 py-3 text-[11px] text-muted-foreground">{footer}</div>}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="flex w-80 flex-col p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="px-5 pb-4 pt-5">{brand}</div>
          {menu(true)}
        </SheetContent>
      </Sheet>

      <div className="lg:pl-[19.25rem]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 bg-background/80 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <Breadcrumbs nav={nav} />
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-10 w-10 items-center justify-center gap-2 rounded-full border border-border/70 bg-card text-sm text-muted-foreground shadow-soft transition hover:border-primary-ink/40 sm:w-72 sm:justify-start sm:px-4"
              aria-label="Search"
            >
              <Search className="size-4 shrink-0" />
              <span className="hidden flex-1 truncate text-left sm:inline">{searchPlaceholder}</span>
              <kbd className="hidden rounded border bg-muted px-1.5 py-0.5 font-sans text-[10px] sm:inline">Ctrl K</kbd>
            </button>
            {actions}
            {user && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="flex items-center gap-2 rounded-full p-1 pr-3 transition hover:bg-card">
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
                    {user.email && <div className="truncate">{user.email}</div>}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {profileHref && (
                    <DropdownMenuItem asChild>
                      <Link href={profileHref}>
                        <UserRound /> My profile
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuLabel className="pb-0 text-[11px] font-semibold uppercase tracking-wider">Appearance</DropdownMenuLabel>
                  <ThemeItems />
                  {onSignOut && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem tone="danger" onSelect={onSignOut}>
                        <LogOut /> Sign out
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </header>
        {banner}
        <main className="mx-auto w-full max-w-[1400px] animate-fade-in px-4 pb-10 pt-4 sm:px-6 lg:px-8 lg:pt-6">{children}</main>
      </div>
      <CommandPalette nav={nav} open={paletteOpen} onOpenChange={setPaletteOpen} placeholder={searchPlaceholder} searchRecords={searchRecords} />
    </div>
  );
}
