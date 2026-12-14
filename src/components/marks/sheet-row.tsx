import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { SHEET_BADGE, fmtMarks } from "@/lib/grades";
import { EN, type T } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  kind: "test" | "exam_paper";
  title: string;
  date: string;
  maxMarks: number;
  status: keyof typeof SHEET_BADGE;
  returnNote: string | null;
  subject: string;
  color: string;
  sectionLabel: string;
  entered: number;
  strength: number;
};

/** One test or exam paper in the teacher app's lists. */
export function SheetRow({ row, today, hint, t = EN }: { row: Row; today: string; hint?: "enter" | "check"; t?: T }) {
  const M = t.teacher.mk;
  const upcoming = row.date > today;
  const pct = row.strength ? Math.min(100, Math.round((row.entered / row.strength) * 100)) : 0;
  const badge =
    hint === "check"
      ? { tone: "warning" as const, label: t.teacher.home.check }
      : row.status === "open" && row.returnNote
        ? { tone: "danger" as const, label: M.sentBack }
        : upcoming
          ? { tone: "info" as const, label: t.date(row.date, "short") }
          : row.status === "open"
            ? { tone: "primary" as const, label: row.entered ? M.inProgress : M.enterMarks }
            : { tone: SHEET_BADGE[row.status].tone, label: M.badge[row.status] };
  return (
    <Link href={`/teacher/marks/${row.id}`} className="flex items-center gap-3 px-3 py-3 transition active:bg-muted">
      <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-xl text-white" style={{ background: row.color }}>
        <span className="text-[10px] font-medium uppercase leading-none opacity-85">{t.date(row.date, "short").split(" ")[1]}</span>
        <span className="text-sm font-semibold leading-tight">{Number(row.date.slice(8))}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">
          {row.sectionLabel} · {row.subject}
        </p>
        <p className="truncate text-[13px] text-muted-foreground">
          {row.kind === "test" ? row.title : row.title.split(" · ")[0]} · {t.common.outOf(fmtMarks(row.maxMarks))}
        </p>
        {!upcoming && row.status === "open" && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", pct === 100 ? "bg-success" : "bg-primary")} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      <Badge tone={badge.tone}>{badge.label}</Badge>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
