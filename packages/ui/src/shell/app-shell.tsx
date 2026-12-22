"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { useTheme } from "next-themes";
import { ChevronRight, ChevronsUpDown, Loader2, LogOut, Menu, Monitor, Moon, Search, Sun, UserRound, type LucideIcon } from "lucide-react";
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
import { brandStyle, cn } from "../lib/utils";
import { activeItem, breadcrumbs, visibleNav, type NavGroup } from "./nav";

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
  /** a school's brand colour re-themes the whole shell */
  brandColor?: string | null;
  nav: NavGroup[];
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
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const on = item.href === active;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                      on ? "bg-primary/10 text-primary" : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <item.icon
                      className={cn("size-[18px] shrink-0", on ? "text-primary" : "text-muted-foreground group-hover:text-foreground")}
                    />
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
            theme === o.key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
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
 * The frame every admin and console page sits in: a sidebar with grouped
 * navigation, a sticky top bar with breadcrumbs, search (Ctrl/⌘ K) and the
 * user menu, and a slide-in menu on phones.
 */
export function AppShell({
  brand,
  brandColor,
  nav: fullNav,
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
  const nav = React.useMemo(() => visibleNav(fullNav, grants, modules), [fullNav, grants, modules]);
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

  return (
    <div style={brandStyle(brandColor)} className="min-h-dvh bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-sidebar lg:flex">
        <div className="px-5 py-5">{brand}</div>
        <div className="flex-1 overflow-y-auto scrollbar-none">
          <SidebarNav nav={nav} />
        </div>
        {footer && <div className="border-t p-3 text-[11px] text-muted-foreground">{footer}</div>}
      </aside>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="px-5 py-5">{brand}</div>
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
          <Breadcrumbs nav={nav} />
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 w-9 items-center justify-center gap-2 rounded-lg border bg-card text-sm text-muted-foreground shadow-soft transition hover:border-primary/40 sm:w-64 sm:justify-start sm:px-3"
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
                  <button type="button" className="flex items-center gap-2 rounded-lg p-1 pr-2 transition hover:bg-muted">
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
        <main className="mx-auto w-full max-w-[1400px] animate-fade-in px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <CommandPalette nav={nav} open={paletteOpen} onOpenChange={setPaletteOpen} placeholder={searchPlaceholder} searchRecords={searchRecords} />
    </div>
  );
}
