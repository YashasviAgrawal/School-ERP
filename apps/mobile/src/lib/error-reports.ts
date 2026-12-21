import * as Sentry from "@sentry/react-native";
import { brand } from "./brand";
import { keepBreadcrumb, scrubEvent, type Who } from "./error-reports-core";

/**
 * Error reports to Sentry from the app, when it was built with
 * EXPO_PUBLIC_SENTRY_DSN. Off otherwise. JavaScript errors and native crashes;
 * no tracing, screenshots, view trees, session replay, console lines or
 * touches, and no user: a report is tagged with the brand, the school and the
 * role, like the API's.
 */

let on = false;

export function startErrorReports() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (on || !dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? (__DEV__ ? "development" : "production"),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    enableAutoPerformanceTracing: false,
    enableUserInteractionTracing: false,
    enableCaptureFailedRequests: false,
    enableAutoConsoleLogs: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    initialScope: { tags: { service: "app", brand: brand.slug } },
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (b) => keepBreadcrumb(b),
  });
  on = true;
}

/** Who is signed in now: their school and role, never their name. */
export function setErrorReportsWho(who: Who | null) {
  if (!on) return;
  Sentry.setTag("school_id", who?.schoolId ?? "none");
  Sentry.setTag("role", who?.role ?? "none");
}

const sent = new WeakSet<object>();

/** An error a screen caught itself (an error boundary): still worth knowing about. */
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
