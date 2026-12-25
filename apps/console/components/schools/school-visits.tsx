"use client";
import * as React from "react";
import { Eye, History, PencilLine } from "lucide-react";
import { groupVisits, type PlatformSchoolDetail, type PlatformVisitGroup, type PlatformVisitPage, type PlatformVisitView } from "@erp/contracts";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { ROLE_LABEL } from "../bits";
import { ErrorState, ListSkeleton } from "../page-state";

/** Every time someone from the platform opened or changed this school, with why. The school sees the same list. */
export function SchoolVisits({ school }: { school: PlatformSchoolDetail }) {
  const first = useApi<PlatformVisitPage>(`/platform/schools/${school.id}/visits`);
  const [more, setMore] = React.useState<{ items: PlatformVisitView[]; cursor: string | null } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const items = [...(first.data?.items ?? []), ...(more?.items ?? [])];
  const cursor = more ? more.cursor : (first.data?.nextCursor ?? null);

  const loadMore = async () => {
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await api.get<PlatformVisitPage>(`/platform/schools/${school.id}/visits`, { query: { cursor } });
      setMore((m) => ({ items: [...(m?.items ?? []), ...page.items], cursor: page.nextCursor }));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="block">
        <CardTitle>Platform visits</CardTitle>
        <CardDescription className="mt-1">
          Who from the platform opened or changed {school.name}, and why. The school&apos;s admins see this same list in their audit log.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {first.error && !first.data ? (
          <ErrorState error={first.error} onRetry={first.reload} />
        ) : !first.data ? (
          <ListSkeleton rows={4} />
        ) : items.length === 0 ? (
          <EmptyState icon={History} title="No visits yet" compact />
        ) : (
          <>
            <ol className="relative space-y-0 border-l pl-6">
              {groupVisits(items).map((v) => (
                <li key={v.id} className="relative pb-5 last:pb-0">
                  <span className="absolute -left-[33px] top-0.5 flex size-5 items-center justify-center rounded-full border bg-card">
                    {v.access === "write" ? <PencilLine className="size-3 text-primary-ink" /> : <Eye className="size-3 text-muted-foreground" />}
                  </span>
                  <div className="text-sm">
                    <span className="font-medium">{v.who.name}</span>
                    {v.who.role && <span className="text-muted-foreground"> · {ROLE_LABEL[v.who.role]}</span>}
                  </div>
                  <div className="mt-0.5 text-sm">{v.reason}</div>
                  <div
                    className="mt-0.5 text-xs text-muted-foreground"
                    title={v.count > 1 ? `${formatDateTime(v.firstAt)} to ${formatDateTime(v.at)}` : formatDateTime(v.at)}
                  >
                    {visitLine(v)} · {timeAgo(v.at)}
                  </div>
                </li>
              ))}
            </ol>
            {cursor && (
              <div className="mt-4 text-center">
                <Button variant="outline" size="sm" loading={busy} onClick={() => void loadMore()}>
                  Show older visits
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** "Changed", "Looked at the admins" or "Looked 3 times: admins, support view". */
function visitLine(v: PlatformVisitGroup) {
  if (v.access === "write") return "Changed";
  const places = [...v.places].reverse().join(", ");
  if (v.count > 1) return places ? `Looked ${v.count} times: ${places}` : `Looked ${v.count} times`;
  return places ? `Looked at the ${places}` : "Looked";
}
