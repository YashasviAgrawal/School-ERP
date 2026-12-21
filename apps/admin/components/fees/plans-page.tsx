"use client";
import * as React from "react";
import Link from "next/link";
import { BookCopy, ChevronRight, Tags } from "lucide-react";
import type { FeePlanList, FeePlanSummary } from "@erp/contracts";
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, Table, TBody, TD, TH, THead, TR, pluralize } from "@erp/ui";
import { useApi } from "@/lib/use-api";
import { Note } from "../bits";
import { ErrorState, RequirePermission } from "../page-state";
import { shortDay } from "../attendance/shared";
import { FeesTabs, Money } from "./shared";

export function PlansPage() {
  return (
    <RequirePermission permission={["fees.view", "fees.manage"]}>
      <Plans />
    </RequirePermission>
  );
}

const STATUS: Record<FeePlanSummary["status"], { label: string; tone: "success" | "warning" | "neutral" }> = {
  published: { label: "Published", tone: "success" },
  draft: { label: "Draft", tone: "warning" },
  none: { label: "Not set", tone: "neutral" },
};

function Plans() {
  const { data, error, reload } = useApi<FeePlanList>("/fees/plans");

  const published = data?.plans.filter((p) => p.status === "published").length ?? 0;
  const drafts = data?.plans.filter((p) => p.status === "draft").length ?? 0;

  return (
    <div className="pb-10">
      <PageHeader
        title="Fees"
        description={
          data
            ? `Each class's fee plan for ${data.session.name}: its instalments, due dates and what every fee head costs in them.`
            : "Each class's fee plan for the year."
        }
      />
      <FeesTabs />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="h-96" />
      ) : data.plans.length === 0 ? (
        <Card>
          <EmptyState icon={BookCopy} title="No classes this year" description="Add classes under Classes & sections, then set each one's fee plan here." />
        </Card>
      ) : (
        <div className="space-y-4">
          {data.heads === 0 && (
            <Note tone="warning" title="Add the fee heads first">
              A plan sets what each head costs, so start with Tuition and the others on{" "}
              <Link href="/fees/heads" className="font-medium underline underline-offset-2">
                Heads &amp; concessions
              </Link>
              .
            </Note>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[13px] font-medium text-muted-foreground">Published</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {published} <span className="text-base font-normal text-muted-foreground">of {data.plans.length} classes</span>
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[13px] font-medium text-muted-foreground">Drafts</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{drafts}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[13px] font-medium text-muted-foreground">Not set yet</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{data.plans.length - published - drafts}</p>
            </Card>
          </div>

          <Card className="overflow-hidden p-0">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Class</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Students</TH>
                  <TH className="text-right">Instalments</TH>
                  <TH>First due</TH>
                  <TH className="text-right">Year&apos;s fee</TH>
                  <TH className="w-10" />
                </TR>
              </THead>
              <TBody>
                {data.plans.map((p) => (
                  <TR key={p.class.id} className="group relative cursor-pointer">
                    <TD className="font-medium">
                      <Link href={`/fees/plans/${p.class.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                        {p.class.name}
                      </Link>
                    </TD>
                    <TD>
                      <Badge tone={STATUS[p.status].tone} dot>
                        {STATUS[p.status].label}
                      </Badge>
                    </TD>
                    <TD className="text-right tabular-nums">{p.students}</TD>
                    <TD className="text-right tabular-nums">{p.instalments || "–"}</TD>
                    <TD className="text-muted-foreground">{p.firstDue ? shortDay(p.firstDue) : "–"}</TD>
                    <TD className="text-right font-medium">
                      <Money value={p.total} dash />
                    </TD>
                    <TD>
                      <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <p className="px-1 text-xs text-muted-foreground">
            The year&apos;s fee is for a student who pays every head that applies to everyone. Transport and other heads the office adds come on top.{" "}
            {pluralize(data.heads, "fee head")} in use.
          </p>
          {data.heads === 0 && (
            <div className="flex justify-center">
              <Button asChild variant="outline">
                <Link href="/fees/heads">
                  <Tags /> Set up fee heads
                </Link>
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
