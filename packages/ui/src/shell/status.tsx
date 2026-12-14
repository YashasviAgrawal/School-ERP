"use client";
import * as React from "react";
import { Activity, Cpu, Database, RefreshCw, Server, Zap } from "lucide-react";
import { Badge } from "../components/badge";
import { Button } from "../components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/card";
import { Skeleton } from "../components/display";
import { cn } from "../lib/utils";

export type HealthLike = { status: "ok" | "degraded"; version: string; checks: Record<string, { ok: boolean; ms: number }> };

const LABELS: Record<string, { label: string; icon: typeof Server; ok: string; bad: string }> = {
  api: { label: "API", icon: Server, ok: "Answering", bad: "Not answering" },
  db: { label: "Database", icon: Database, ok: "Connected", bad: "Unreachable" },
  redis: { label: "Queue & cache", icon: Zap, ok: "Connected", bad: "Unreachable" },
  worker: { label: "Background jobs", icon: Cpu, ok: "Running", bad: "Not running" },
};

/** Live state of the API, database, Redis and worker, refreshed every 30 seconds. */
export function SystemStatusCard({ load, className }: { load: (signal: AbortSignal) => Promise<HealthLike>; className?: string }) {
  const [state, setState] = React.useState<{ data?: HealthLike; error?: string; at?: Date; loading: boolean }>({ loading: true });

  const run = React.useCallback(
    (signal: AbortSignal) =>
      load(signal).then(
        (data) => setState({ data, at: new Date(), loading: false }),
        (e: unknown) => {
          if (!signal.aborted) setState({ error: e instanceof Error ? e.message : "Can't reach the server.", at: new Date(), loading: false });
        },
      ),
    [load],
  );

  React.useEffect(() => {
    const ctl = new AbortController();
    const first = setTimeout(() => void run(ctl.signal), 0);
    const t = setInterval(() => void run(ctl.signal), 30_000);
    return () => {
      ctl.abort();
      clearTimeout(first);
      clearInterval(t);
    };
  }, [run]);

  const rows = state.error
    ? [{ key: "api", ok: false, ms: -1 }]
    : state.data
      ? [{ key: "api", ok: true, ms: -1 }, ...Object.entries(state.data.checks).map(([key, c]) => ({ key, ...c }))]
      : [];
  const allOk = !state.error && state.data?.status === "ok" && rows.every((r) => r.ok);

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Activity className="size-4 text-muted-foreground" /> System status
          </CardTitle>
          <CardDescription>
            {state.at ? `Checked at ${state.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "Checking…"}
            {state.data?.version ? ` · v${state.data.version}` : ""}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {!state.loading || state.data || state.error ? (
            <Badge tone={allOk ? "success" : "danger"}>{allOk ? "All systems normal" : "Needs attention"}</Badge>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Check again"
            onClick={() => {
              setState((s) => ({ ...s, loading: true }));
              void run(new AbortController().signal);
            }}
            disabled={state.loading}
          >
            <RefreshCw className={cn(state.loading && "animate-spin")} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {!state.data && !state.error ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {rows.map((r) => {
              const meta = LABELS[r.key] ?? { label: r.key, icon: Server, ok: "OK", bad: "Down" };
              return (
                <li key={r.key} className="flex items-center gap-3 rounded-xl border bg-background/60 p-3">
                  <div className={cn("flex size-9 items-center justify-center rounded-lg", r.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}>
                    <meta.icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{meta.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {r.ok ? meta.ok : meta.bad}
                      {r.ok && r.ms >= 0 && r.key !== "worker" ? ` · ${r.ms} ms` : ""}
                    </div>
                  </div>
                  <span className={cn("size-2.5 rounded-full", r.ok ? "bg-success shadow-[0_0_0_4px] shadow-success/15" : "bg-danger")} />
                </li>
              );
            })}
          </ul>
        )}
        {state.error && <p className="mt-3 text-sm text-danger">{state.error}</p>}
      </CardContent>
    </Card>
  );
}
