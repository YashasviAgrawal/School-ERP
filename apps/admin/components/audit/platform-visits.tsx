"use client";
import * as React from "react";
import { Eye, PencilLine, ShieldCheck } from "lucide-react";
import { groupVisits, type PlatformVisitGroup, type PlatformVisitPage, type PlatformVisitView } from "@erp/contracts";
import { Button, Card, EmptyState, Skeleton, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatTime } from "@/lib/format";
import { ErrorState } from "../page-state";

const ROLE: Record<string, string> = { super_admin: "Super admin", onboarding: "Onboarding", support: "Support" };

/**
 * Lock 1, the school's side: every time someone from the platform team
 * opened or changed this school, who it was and the reason they gave.
 */
export function PlatformVisits() {
  const [page, setPage] = React.useState<{ items: PlatformVisitView[]; cursor: string | null; error?: unknown; loaded: boolean }>({
    items: [],
    cursor: null,
    loaded: false,
  });
  const [retry, setRetry] = React.useState(0);
  const [more, setMore] = React.useState(false);

  React.useEffect(() => {
    let stale = false;
    api.get<PlatformVisitPage>("/audit/platform-visits").then(
      (p) => !stale && setPage({ items: p.items, cursor: p.nextCursor, loaded: true }),
      (error: unknown) => !stale && setPage({ items: [], cursor: null, error, loaded: true }),
    );
    return () => {
      stale = true;
    };
  }, [retry]);

  const loadMore = async () => {
    if (!page.cursor) return;
    setMore(true);
    try {
      const p = await api.get<PlatformVisitPage>("/audit/platform-visits", { query: { cursor: page.cursor } });
      setPage((cur) => ({ ...cur, items: [...cur.items, ...p.items], cursor: p.nextCursor }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMore(false);
    }
  };

  if (page.error) return <ErrorState error={page.error} onRetry={() => setRetry((r) => r + 1)} />;
  if (!page.loaded)
    return (
      <div className="space-y-2.5" aria-busy="true" aria-label="Loading">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-16" />
        ))}
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
        <p className="text-muted-foreground">
          The platform team can only open your school&apos;s data with a reason, and every visit is listed here. Something you don&apos;t recognise? Write to
          the platform&apos;s support with the date and time.
        </p>
      </div>
      {page.items.length === 0 ? (
        <Card>
          <EmptyState icon={Eye} title="No visits yet" description="Nobody from the platform has opened your school's data." />
        </Card>
      ) : (
        <Card className="divide-y">
          {groupVisits(page.items).map((v) => (
            <div key={v.id} className="flex items-start gap-3 p-4">
              <div
                className={
                  v.access === "write"
                    ? "flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground"
                    : "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
                }
              >
                {v.access === "write" ? <PencilLine className="size-4" /> : <Eye className="size-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm">
                  <span className="font-medium">{v.who.name}</span>
                  <span className="text-muted-foreground">
                    {v.who.role ? ` · ${ROLE[v.who.role] ?? v.who.role}` : ""} · {visitLine(v)}
                  </span>
                </div>
                <div className="mt-0.5 text-sm">&ldquo;{v.reason}&rdquo;</div>
              </div>
              <div className="shrink-0 text-right text-xs text-muted-foreground">
                {formatDateTime(v.at)}
                {v.count > 1 && <div className="mt-0.5">from {formatTime(v.firstAt)}</div>}
              </div>
            </div>
          ))}
        </Card>
      )}
      {page.cursor && (
        <div className="text-center">
          <Button variant="outline" size="sm" loading={more} onClick={() => void loadMore()}>
            Show older visits
          </Button>
        </div>
      )}
    </div>
  );
}

/** "made a change", "looked at the admins" or "looked 3 times: admins, support view". */
function visitLine(v: PlatformVisitGroup) {
  if (v.access === "write") return "made a change";
  const places = [...v.places].reverse().join(", ");
  if (v.count > 1) return places ? `looked ${v.count} times: ${places}` : `looked ${v.count} times`;
  return places ? `looked at the ${places}` : "looked";
}
