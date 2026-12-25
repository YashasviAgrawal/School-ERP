"use client";
import * as React from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { reportError, setErrorReportsWho, startErrorReports } from "../lib/error-reports";

export { reportError } from "../lib/error-reports";

/**
 * Starts error reports once (when the app was built with a DSN) and keeps them
 * tagged with who is signed in. Renders nothing.
 */
export function ErrorReports({
  app,
  dsn,
  release,
  who,
}: {
  app: "admin" | "console";
  dsn?: string;
  release?: string;
  /** null while nobody is signed in */
  who: { schoolId: string | null; role: string | null } | null;
}) {
  React.useEffect(() => {
    startErrorReports({ app, dsn, release });
  }, [app, dsn, release]);
  const schoolId = who?.schoolId ?? null;
  const role = who?.role ?? null;
  React.useEffect(() => {
    setErrorReportsWho(schoolId || role ? { schoolId, role } : null);
  }, [schoolId, role]);
  return null;
}

/**
 * What a page shows when it broke while drawing: a calm card, a way to try
 * again, and a report (with the error's digest, which matches the server log).
 */
export function PageCrashed({
  error,
  reset,
  where,
  fullPage = false,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  where: string;
  fullPage?: boolean;
}) {
  React.useEffect(() => {
    reportError(error, where);
  }, [error, where]);
  return (
    <div className={fullPage ? "bg-canvas flex min-h-dvh items-center justify-center p-6" : "flex min-h-[60vh] items-center justify-center p-6"}>
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-warning-soft text-warning">
          <TriangleAlert className="size-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight">This page stopped working</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Nothing you saved is lost. Try again; if it keeps happening, tell us what you were doing and we&apos;ll look into it.
        </p>
        {error.digest && <p className="mt-3 font-mono text-[11px] text-muted-foreground">Reference {error.digest}</p>}
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/90"
          >
            <RotateCcw className="size-4" />
            Try again
          </button>
          <a href="/" className="inline-flex h-10 items-center rounded-lg border bg-card px-4 text-sm font-medium shadow-soft transition hover:bg-muted">
            Go to the dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
