import type { LucideIcon } from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** only light up on this exact path (for the home item) */
  exact?: boolean;
  /** shown only when the person holds this permission, or any one of several (the API still checks every call) */
  permission?: string | string[];
  /** shown only when the school's plan includes this module */
  module?: string;
  /** a short note under the label in search, e.g. "Module 5" */
  hint?: string;
};

export type NavGroup = { label: string; items: NavItem[] };

/** Hide what the person can't use. With no grants given (Module 1, before sign-in exists) everything shows. */
export function visibleNav(nav: NavGroup[], grants?: string[], modules?: string[]): NavGroup[] {
  const holds = (p: string | string[]) => (Array.isArray(p) ? p : [p]).some((x) => grants!.includes(x));
  const can = (i: NavItem) => (!i.permission || !grants || holds(i.permission)) && (!i.module || !modules || modules.includes(i.module));
  return nav.map((g) => ({ ...g, items: g.items.filter(can) })).filter((g) => g.items.length > 0);
}

export function isActive(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

/** The nav item a path belongs to: the longest href that matches, so /students/import lights up Students. */
export function activeItem(nav: NavGroup[], pathname: string) {
  let best: { group: NavGroup; item: NavItem } | undefined;
  for (const group of nav) {
    for (const item of group.items) {
      if (isActive(pathname, item.href, item.exact) && (!best || item.href.length > best.item.href.length)) best = { group, item };
    }
  }
  return best;
}

const titleCase = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Breadcrumbs from the nav: group, item, then any deeper path segments. */
export function breadcrumbs(nav: NavGroup[], pathname: string): { label: string; href?: string }[] {
  const hit = activeItem(nav, pathname);
  if (!hit) return [];
  const crumbs: { label: string; href?: string }[] = [];
  if (hit.group.label && hit.group.label !== hit.item.label) crumbs.push({ label: hit.group.label });
  crumbs.push({ label: hit.item.label, href: hit.item.href });
  const rest = pathname.slice(hit.item.href.length).split("/").filter(Boolean);
  const isId = (seg?: string) => !!seg && /^[0-9a-f-]{20,}$/i.test(seg);
  let href = hit.item.href;
  rest.forEach((seg, i) => {
    href += `/${seg}`;
    // ids are not worth showing; the page names the record itself. A segment
    // just before an id (exams/classes/<id>) only groups records and has no
    // page of its own, so it is left out too.
    if (isId(seg) || isId(rest[i + 1])) return;
    crumbs.push({ label: titleCase(decodeURIComponent(seg)), href });
  });
  return crumbs;
}

/**
 * A main-menu entry. With `items` it opens its own menu, shown in place of the
 * main menu while the person works in that area; without, it is one page.
 */
export type NavArea = {
  key: string;
  label: string;
  icon: LucideIcon;
  /** one line under the area's name, at the top of its own menu */
  description?: string;
  /** a single page (Dashboard, Reports) */
  href?: string;
  exact?: boolean;
  permission?: string | string[];
  module?: string;
  /** the area's own menu */
  items?: NavItem[];
};

/** Areas and entries this person can use; an area with nothing left goes. */
export function visibleAreas(areas: NavArea[], grants?: string[], modules?: string[]): NavArea[] {
  const holds = (p: string | string[]) => (Array.isArray(p) ? p : [p]).some((x) => grants!.includes(x));
  const can = (i: { permission?: string | string[]; module?: string }) =>
    (!i.permission || !grants || holds(i.permission)) && (!i.module || !modules || modules.includes(i.module));
  return areas.flatMap((a) => {
    if (!a.items) return can(a) ? [a] : [];
    const items = a.items.filter(can);
    return items.length > 0 ? [{ ...a, items }] : [];
  });
}

/** Where choosing an area takes the person: its first page they can open. */
export function areaHome(area: NavArea) {
  return area.items?.[0]?.href ?? area.href ?? "/";
}

/** The areas as groups, for search and breadcrumbs: the single pages (Dashboard, Reports) together first, then each area's pages under its name. */
export function areaGroups(areas: NavArea[]): NavGroup[] {
  const single = areas.filter((a) => !a.items).map((a) => ({ label: a.label, href: areaHome(a), icon: a.icon, exact: a.exact }));
  const grouped = areas.filter((a) => a.items).map((a) => ({ label: a.label, items: a.items! }));
  return single.length > 0 ? [{ label: "", items: single }, ...grouped] : grouped;
}

/** The area a path belongs to, and the entry in it: the longest href that matches, across every area. */
export function activeArea(areas: NavArea[], pathname: string): { area: NavArea; item?: NavItem } | undefined {
  let best: { area: NavArea; item?: NavItem; len: number } | undefined;
  for (const area of areas) {
    const entries = area.items ?? [{ label: area.label, href: areaHome(area), icon: area.icon, exact: area.exact }];
    for (const it of entries) {
      if (isActive(pathname, it.href, it.exact) && (!best || it.href.length > best.len))
        best = { area, item: area.items ? it : undefined, len: it.href.length };
    }
  }
  return best && { area: best.area, item: best.item };
}
