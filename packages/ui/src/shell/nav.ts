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
  let href = hit.item.href;
  for (const seg of rest) {
    href += `/${seg}`;
    // ids are not worth showing; the page names the record itself
    if (/^[0-9a-f-]{20,}$/i.test(seg)) continue;
    crumbs.push({ label: titleCase(decodeURIComponent(seg)), href });
  }
  return crumbs;
}
