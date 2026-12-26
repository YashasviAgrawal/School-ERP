"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import { ChevronsUpDown, Loader2, LogOut, Menu, Monitor, Moon, Search, Sun, UserRound, type LucideIcon } from "lucide-react";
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
import { activeArea, activeItem, areaGroups, areaHome, visibleAreas, visibleNav, type NavArea, type NavGroup } from "./nav";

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
  /** counts that need action, by area key (registers to mark, fees overdue…) */
  counts?: Record<string, number>;
  footer?: React.ReactNode;
  profileHref?: string;
  onSignOut?: () => void;
  searchPlaceholder?: string;
  /** records to look up as the person types (2+ characters), each group already limited to what they may see */
  searchRecords?: (query: string) => Promise<SearchHitGroup[]>;
  children: React.ReactNode;
};

/** One menu entry: icon, word and, when something waits there, an orange count. */
function NavLink({
  href,
  icon: Icon,
  label,
  on,
  count,
  onNavigate,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  on: boolean;
  count?: number;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={on ? "page" : undefined}
      className={cn(
        "group flex h-10 items-center gap-3 rounded-full px-3.5 text-label transition-colors duration-150",
        on ? "bg-primary-soft font-semibold text-primary-soft-foreground" : "text-sidebar-foreground hover:bg-muted",
      )}
    >
      <Icon className={cn("size-[18px] shrink-0", on ? "text-primary-soft-foreground" : "text-muted-foreground group-hover:text-foreground")} strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      {count ? (
        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1.5 text-[11px] font-semibold text-black tabular-nums">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}

/** The platform console's menu: headed groups of pages. */
function SidebarNav({ nav, onNavigate }: { nav: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = activeItem(nav, pathname)?.item.href;
  return (
    <nav className="space-y-5 px-3 pb-6" aria-label="Main">
      {nav.map((group) => (
        <div key={group.label || "main"}>
          {group.label && <div className="px-3.5 pb-1.5 text-caption text-muted-foreground">{group.label}</div>}
          <ul className="space-y-0.5">
            {group.items.map((item) => (
              <li key={item.href}>
                <NavLink href={item.href} icon={item.icon} label={item.label} on={item.href === active} onNavigate={onNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * The admin panel's menu: one flat list of areas in the order of a school's
 * day. An area's own pages are tabs at the top of the page (AreaTabs), so
 * the menu never changes under the person's hand.
 */
function AreaNav({ areas, counts, onNavigate }: { areas: NavArea[]; counts?: Record<string, number>; onNavigate?: () => void }) {
  const pathname = usePathname();
  const hit = activeArea(areas, pathname);
  return (
    <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 scrollbar-none">
      <ul className="space-y-0.5">
        {areas.map((area) => (
          <li key={area.key}>
            <NavLink
              href={areaHome(area)}
              icon={area.icon}
              label={area.label}
              on={hit?.area.key === area.key}
              count={counts?.[area.key]}
              onNavigate={onNavigate}
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The pages of the area the person is in, as quiet pill tabs above the page. */
function AreaTabs({ areas }: { areas: NavArea[] }) {
  const pathname = usePathname();
  const hit = activeArea(areas, pathname);
  const items = hit?.area.items;
  if (!items || items.length < 2) return null;
  return (
    <nav aria-label={hit.area.label} className="-mx-1 min-w-0 overflow-x-auto scrollbar-none">
      <ul className="flex w-max items-center gap-1 px-1">
        {items.map((it) => {
          const on = hit.item?.href === it.href;
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center whitespace-nowrap rounded-full px-4 text-sm transition-colors duration-150",
                  on ? "bg-card font-semibold text-foreground" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                )}
              >
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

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
            theme === o.key ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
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
 * The frame every admin and console page sits in: the side navigation on
 * white (logo, the school, search, the menu, the person at the bottom) and
 * the main area on page grey, with the area's pages as tabs and the shell's
 * own controls on the right. On phones the menu slides in from the left.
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
  counts,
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
      <AreaNav areas={areas} counts={counts} onNavigate={phone ? () => setMobileOpen(false) : undefined} />
    ) : (
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-none">
        <SidebarNav nav={nav} onNavigate={phone ? () => setMobileOpen(false) : undefined} />
      </div>
    );

  const searchButton = (
    <button
      type="button"
      onClick={() => {
        setMobileOpen(false);
        setPaletteOpen(true);
      }}
      className="flex h-10 w-full items-center gap-2.5 rounded-full bg-muted px-3.5 text-sm text-muted-foreground transition-colors hover:bg-border/70 hover:text-foreground"
      aria-label="Search"
    >
      <Search className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="flex-1 truncate text-left">Search</span>
      <kbd className="rounded-md bg-card px-1.5 py-0.5 font-sans text-[10px]">Ctrl K</kbd>
    </button>
  );

  const userMenu = user && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-muted">
          <Avatar name={user.name} src={user.photoUrl} size={36} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-label font-semibold">{user.name}</div>
            <div className="truncate text-xs text-muted-foreground">{user.roleLabel}</div>
          </div>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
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
        <DropdownMenuLabel className="pb-0 text-caption">Light or dark screen</DropdownMenuLabel>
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
  );

  const side = (phone: boolean) => (
    <>
      <div className="px-5 pb-4 pt-5">{brand}</div>
      <div className="px-3 pb-3">{searchButton}</div>
      {menu(phone)}
      <div className="px-3 pb-3 pt-2">
        {userMenu}
        {footer && <div className="px-2 pt-2 text-[11px] text-muted-foreground">{footer}</div>}
      </div>
    </>
  );

  return (
    <div className="min-h-dvh bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col bg-sidebar lg:flex">{side(false)}</aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="flex w-[min(18rem,85vw)] flex-col p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          {side(true)}
        </SheetContent>
      </Sheet>

      <div className="lg:pl-[248px]">
        {/* phones: the menu button and the logo; computers: the area's pages and the shell's controls */}
        <header className="sticky top-0 z-20 flex min-h-14 items-center gap-3 bg-background px-4 py-2 sm:px-5 lg:static lg:min-h-0 lg:pt-4 lg:pb-0">
          <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <div className="min-w-0 flex-1">{areas ? <AreaTabs areas={areas} /> : null}</div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setPaletteOpen(true)} aria-label="Search">
              <Search />
            </Button>
            {actions}
          </div>
        </header>
        {banner}
        <main className="mx-auto w-full max-w-[1440px] animate-fade-in px-4 pb-10 pt-3 sm:px-5 lg:pt-5">{children}</main>
      </div>
      <CommandPalette nav={nav} open={paletteOpen} onOpenChange={setPaletteOpen} placeholder={searchPlaceholder} searchRecords={searchRecords} />
    </div>
  );
}
