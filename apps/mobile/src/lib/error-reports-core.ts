import type { Me } from "@erp/contracts";

/**
 * The parts of error reporting that don't need React Native (kept here so
 * they can be tested): who to tag a report with, and what to take out of it.
 */

export type Who = { schoolId: string; role: string };

/** The school and role of whoever is signed in; never their name or phone. */
export function whoFromMe(me: Me | null): Who | null {
  return me ? { schoolId: me.school.id, role: me.role.key ?? "custom" } : null;
}

/** Query strings can carry a phone number or what was searched for. */
export const noQuery = (url: string) => url.split("?")[0].split("#")[0];

type Crumb = { category?: string; data?: Record<string, unknown> };
type Ev = {
  user?: unknown;
  request?: { url?: string; cookies?: unknown; headers?: unknown; data?: unknown; query_string?: unknown };
  breadcrumbs?: Crumb[];
};

/** Breadcrumbs that can hold what a person typed or saw on screen. */
const PERSONAL = /^(console|touch|ui\.|navigation\.params)/;

export function keepBreadcrumb<C extends Crumb>(c: C): C | null {
  if (c.category && PERSONAL.test(c.category)) return null;
  if (c.data) {
    for (const k of ["url", "from", "to"]) if (typeof c.data[k] === "string") c.data[k] = noQuery(c.data[k] as string);
  }
  return c;
}

export function scrubEvent<E extends Ev>(event: E): E {
  delete event.user;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = noQuery(event.request.url);
  }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map((c) => keepBreadcrumb(c)).filter((c): c is Crumb => c !== null);
  return event;
}
