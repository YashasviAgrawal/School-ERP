import * as Sentry from "@sentry/node";
import { env } from "../config/env";

/** Who and where an error happened: never a name, phone or body, only ids and the role. */
export type ErrorContext = {
  schoolId?: string | null;
  role?: string | null;
  requestId?: string | null;
  /** "GET /students/:id" (the route pattern, not the path with ids) */
  route?: string | null;
  /** "pdf/report-card" for a worker job */
  job?: string | null;
  /** the caller's X-Client-Id ("app.common.android", "admin-web"), when it is one */
  client?: string | null;
};

/** The school and role of a signed-in request, as the logs carry them (see app.module's customProps). */
export function whoFrom(auth: { kind: string; schoolId?: string; roleKey?: string | null; role?: string } | undefined) {
  if (!auth) return { schoolId: null, role: null };
  return auth.kind === "platform" ? { schoolId: null, role: `platform:${auth.role}` } : { schoolId: auth.schoolId ?? null, role: auth.roleKey ?? "custom" };
}

let on = false;

/** Headers and fields that can carry a person's data or a secret: never sent. */
const SECRET = /authorization|cookie|token|secret|password|otp|phone|email/i;

/**
 * Error reports to Sentry for the API or the worker, when SENTRY_DSN is set.
 * Off otherwise (development, tests, a self-hosted school without it). No
 * performance tracing, no request bodies, cookies or headers with tokens, and
 * no user: an error is tagged with the school, the role and the request id,
 * which is enough to find it in the logs.
 */
export function startErrorReports(service: "api" | "worker", options: Partial<Sentry.NodeOptions> = {}) {
  const dsn = options.dsn ?? env().SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: env().NODE_ENV,
    release: env().APP_VERSION,
    // no user, cookies, headers, bodies, query strings, queue payloads or local variables
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
    initialScope: { tags: { service } },
    beforeSend: scrub,
    // errors only: no tracing, so nothing needs to hook modules as they load
    enableRuntimeChannelInjection: false,
    ...options,
  });
  on = true;
  return true;
}

/** Report an error that wasn't expected (a 500, a failed job). */
export function reportError(err: unknown, ctx: ErrorContext = {}) {
  if (!on) return;
  Sentry.withScope((scope) => {
    scope.setTag("school_id", ctx.schoolId ?? "none");
    scope.setTag("role", ctx.role ?? "none");
    if (ctx.requestId) scope.setTag("request_id", ctx.requestId);
    if (ctx.route) scope.setTag("route", ctx.route);
    if (ctx.job) scope.setTag("job", ctx.job);
    if (ctx.client) scope.setTag("client", ctx.client);
    Sentry.captureException(err);
  });
}

/** A worker job failed: reported once its last try has failed, not on each retry. */
export function reportJobFailure(
  queue: string,
  job: { name: string; data?: { schoolId?: string | null }; attemptsMade: number; opts: { attempts?: number } } | undefined,
  err: unknown,
) {
  if (job && job.attemptsMade < (job.opts.attempts ?? 1)) return;
  reportError(err, { schoolId: job?.data?.schoolId ?? null, role: "worker", job: `${queue}/${job?.name ?? "?"}` });
}

/** Wait for reports on their way out (before the process stops). */
export async function flushErrorReports(ms = 2000) {
  if (on) await Sentry.flush(ms);
}

/** Take anything personal out of an event before it leaves. */
export function scrub<E extends Sentry.ErrorEvent>(event: E): E {
  delete event.user;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
    if (event.request.headers) {
      for (const k of Object.keys(event.request.headers)) if (SECRET.test(k)) delete event.request.headers[k];
    }
  }
  for (const b of event.breadcrumbs ?? []) {
    if (b.data) for (const k of Object.keys(b.data)) if (SECRET.test(k)) delete b.data[k];
    if (typeof b.data?.url === "string") b.data.url = b.data.url.split("?")[0];
  }
  return event;
}
