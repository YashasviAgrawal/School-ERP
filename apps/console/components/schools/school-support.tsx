"use client";
import { LifeBuoy, LogIn, PencilLine } from "lucide-react";
import type { PlatformSchoolDetail, SupportView } from "@erp/contracts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatCard } from "@erp/ui";
import { timeAgo } from "@/lib/format";
import { number } from "../bits";
import { ErrorState, ListSkeleton } from "../page-state";
import { ReasonBar } from "../reason";
import { OpenWithReason, useVisitData, type VisitReasonApi } from "./visit-data";

/** What happened to an audit action, in words. */
const ACTION: Record<string, string> = {
  "role.create": "Made a role",
  "role.update": "Changed a role",
  "role.delete": "Deleted a role",
  "member.add": "Added a person",
  "member.update": "Changed a person's role",
  "member.remove": "Removed a person",
  "auth.password_reset": "Reset a password",
  "auth.sign_out_everyone": "Signed everyone out",
  "school.create": "Set up the school",
  "school.update": "Changed the school's details",
  "school.logo": "Changed the logo",
  "school.status": "Changed the status",
  "school.plan": "Changed the plan",
  "school.export": "Exported the school's data",
};

/** Read-only: enough to understand a support question without opening anyone's records. */
export function SchoolSupport({ school, visit }: { school: PlatformSchoolDetail; visit: VisitReasonApi }) {
  const { data, error, reload, opened } = useVisitData<SupportView>(`/platform/schools/${school.id}/support`, visit);
  if (!opened)
    return (
      <OpenWithReason
        icon={LifeBuoy}
        title="Support view"
        description="Read-only: how many people the school has by audience, its roles, recent changes and sign-ins. Opening it is logged in the school's visits log."
        visit={visit}
      />
    );
  return (
    <div className="space-y-4">
      <ReasonBar reason={visit.reason!} onChange={() => void visit.change()} />
      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={4} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard label="Staff" value={number(data.people.staff ?? 0)} />
            <StatCard label="Students" value={number(data.people.student ?? 0)} tone="info" />
            <StatCard label="Parents" value={number(data.people.parent ?? 0)} tone="success" />
            <StatCard
              label="Roles"
              value={number(data.roles.length)}
              tone="warning"
              hint={`${data.roles.filter((r) => r.members === 0).length} with nobody in them`}
            />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card>
              <CardHeader className="block">
                <CardTitle>Roles</CardTitle>
                <CardDescription className="mt-1">With how many people hold each.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {data.roles.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                      <span className="truncate">{r.name}</span>
                    </span>
                    <span className="tabular-nums text-muted-foreground">{r.members}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <PencilLine className="size-4 text-muted-foreground" /> Recent changes
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {data.recentChanges.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
                {data.recentChanges.map((c) => (
                  <div key={c.id} className="text-sm">
                    <div>
                      <span className="font-medium">{c.actor}</span> · {ACTION[c.action] ?? c.action}
                      {c.subject && <span className="text-muted-foreground">: {c.subject}</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{timeAgo(c.at)}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <LogIn className="size-4 text-muted-foreground" /> Recent sign-ins
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 pt-0">
                {data.recentSignIns.length === 0 && <p className="text-sm text-muted-foreground">Nobody has signed in yet.</p>}
                {data.recentSignIns.map((s, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.name}</div>
                      <div className="text-xs text-muted-foreground">{s.role}</div>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(s.at)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
