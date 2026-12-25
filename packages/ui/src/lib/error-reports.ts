import * as Sentry from "@sentry/browser";

/**
 * Error reports to Sentry from the admin panel and the platform console, when the
 * app was built with NEXT_PUBLIC_SENTRY_DSN. Off otherwise. Errors only: no
 * tracing, no session replay, no user, and nothing a person typed. Each report
 * is tagged with the school and role of whoever was signed in, like the API's.
 */

let on = false;

/** Query strings can carry what someone searched for (a child's name): never sent. */
const noQuery = (url: string) => url.split("?")[0].split("#")[0];

export function startErrorReports(o: {
  app: "admin" | "console";
  dsn?: string;
  release?: string;
  environment?: string;
  transport?: Sentry.BrowserOptions["transport"];
}) {
  if (on || !o.dsn || typeof window === "undefined") return on;
  Sentry.init({
    dsn: o.dsn,
    release: o.release,
    environment: o.environment ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false },
    integrations: (defaults) => [
      // no console lines or clicks, which can hold names; pages visited and calls made are kept (addresses only)
      ...defaults.filter((i) => i.name !== "Breadcrumbs" && i.name !== "Console"),
      Sentry.breadcrumbsIntegration({ dom: false }),
    ],
    initialScope: { tags: { service: o.app } },
    beforeSend: scrubEvent,
    beforeBreadcrumb: (b) => {
      if (b.data) {
        for (const k of ["url", "from", "to"]) if (typeof b.data[k] === "string") b.data[k] = noQuery(b.data[k]);
      }
      return b;
    },
    ...(o.transport ? { transport: o.transport } : {}),
  });
  on = true;
  return on;
}

/** Who is signed in now: their school and role, never their name. */
export function setErrorReportsWho(who: { schoolId: string | null; role: string | null } | null) {
  if (!on) return;
  Sentry.setTag("school_id", who?.schoolId ?? "none");
  Sentry.setTag("role", who?.role ?? "none");
}

/** Errors already sent: a boundary can show the same one twice (React runs effects twice in development). */
const sent = new WeakSet<object>();

/** An error a page caught itself (an error boundary): still worth knowing about. */
export function reportError(err: unknown, where?: string) {
  if (!on) return;
  if (typeof err === "object" && err) {
    if (sent.has(err)) return;
    sent.add(err);
  }
  Sentry.withScope((scope) => {
    if (where) scope.setTag("where", where);
    Sentry.captureException(err);
  });
}

export function scrubEvent<E extends Sentry.ErrorEvent>(event: E): E {
  delete event.user;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    delete event.request.headers;
    if (event.request.url) event.request.url = noQuery(event.request.url);
  }
  return event;
}

export const errorReportsOn = () => on;
