"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ClipboardList } from "lucide-react";
import type { ExamDetail, ExamSummary } from "@erp/contracts";
import { Card, EmptyState, PageHeader, Select, Skeleton } from "@erp/ui";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ErrorState, RequirePermission } from "../page-state";
import { ReportCards } from "./report-cards-panel";

export function ReportCardsPage() {
  return (
    <RequirePermission permission={["reportcards.view", "reportcards.publish"]}>
      <Cards />
    </RequirePermission>
  );
}

/** Report cards by exam and class: the ones whose results are out. */
function Cards() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can } = useSession();
  const listsExams = can("exams.manage") || can("marks.publish") || can("marks.verify");
  const exams = useApi<ExamSummary[]>(listsExams ? "/exams" : null);
  const out = (exams.data ?? []).filter((e) => e.released > 0);
  const latest = [...out].sort((a, b) => (b.to ?? "").localeCompare(a.to ?? ""))[0];
  const examId = out.some((e) => e.id === params.get("exam")) ? params.get("exam")! : (latest?.id ?? "");
  const detail = useApi<ExamDetail>(examId ? `/exams/${examId}` : null);
  const released = (detail.data?.id === examId ? detail.data.classes : []).filter((k) => k.released);
  const classId = released.some((k) => k.id === params.get("class")) ? params.get("class")! : (released[0]?.id ?? "");

  const go = (next: { exam?: string; class?: string }) => {
    const p = new URLSearchParams(params.toString());
    if (next.exam !== undefined) {
      p.set("exam", next.exam);
      p.delete("class");
    }
    if (next.class !== undefined) p.set("class", next.class);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Report cards"
        description="A report card for every student, made on the school's letterhead when a class's results go out. Families download them in the app."
      />
      {!listsExams ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="Open report cards from a class"
            description="Your role sees report cards, but not the list of exams. Ask the school admin."
          />
        </Card>
      ) : exams.error && !exams.data ? (
        <ErrorState error={exams.error} onRetry={exams.reload} />
      ) : !exams.data ? (
        <Skeleton className="h-72" />
      ) : out.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="No results out yet"
            description="Report cards are made for a class when its results are published."
            action={
              <Link href="/exams" className="text-sm font-medium text-primary hover:underline">
                Go to Exams &amp; marks
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Select value={examId} onChange={(e) => go({ exam: e.target.value })} aria-label="Exam" className="w-full sm:w-56">
              {out.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
            <Select value={classId} onChange={(e) => go({ class: e.target.value })} aria-label="Class" className="w-full sm:w-44" disabled={!released.length}>
              {released.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          </div>
          {detail.error && !detail.data ? (
            <ErrorState error={detail.error} onRetry={detail.reload} />
          ) : examId && classId ? (
            <ReportCards examId={examId} classId={classId} />
          ) : (
            <Skeleton className="h-72" />
          )}
        </div>
      )}
    </div>
  );
}
