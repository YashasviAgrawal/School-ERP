"use client";
import { DIFFICULTIES, DIFFICULTY_LABEL, type Difficulty, type PaperLinks, type QuestionType } from "@erp/contracts";
import { cn, toast } from "@erp/ui";
import { api, errorMessage } from "@/lib/api";

/** How each difficulty looks: green, amber, red. */
export const DIFF: Record<Difficulty, { tone: "success" | "warning" | "danger"; bar: string; text: string }> = {
  easy: { tone: "success", bar: "bg-success", text: "text-success" },
  medium: { tone: "warning", bar: "bg-warning", text: "text-[color-mix(in_oklch,var(--warning)_75%,black)] dark:text-warning" },
  hard: { tone: "danger", bar: "bg-danger", text: "text-danger" },
};

/** Short names for the question types, for badges and tight columns. */
export const SHORT_TYPE: Record<QuestionType, string> = {
  mcq: "MCQ",
  very_short: "Very short",
  short: "Short",
  long: "Long",
  case_based: "Case-based",
};

/** What a new question of each type is usually worth. */
export const DEFAULT_MARKS: Record<QuestionType, number> = { mcq: 1, very_short: 2, short: 3, long: 4, case_based: 4 };

/** 2 → "2", 2.5 → "2.5". */
export const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
export const marksText = (n: number) => `${num(n)} ${n === 1 ? "mark" : "marks"}`;

/** 120 → "2 h", 90 → "1 h 30 min", 40 → "40 min". */
export function minutesText(m: number) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** A bar split into easy, medium and hard, sized by the numbers given (counts or percentages). */
export function MixBar({ mix, className }: { mix: Record<Difficulty, number>; className?: string }) {
  const total = DIFFICULTIES.reduce((a, d) => a + Math.max(0, mix[d]), 0);
  return (
    <div className={cn("flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      {total > 0 &&
        DIFFICULTIES.map((d) =>
          mix[d] > 0 ? (
            <span key={d} className={cn("h-full first:rounded-l-full last:rounded-r-full", DIFF[d].bar)} style={{ width: `${(mix[d] / total) * 100}%` }} />
          ) : null,
        )}
    </div>
  );
}

/** "Easy 4 · Medium 4 · Hard 2", with a coloured dot for each. */
export function MixLegend({ mix, suffix = "", className }: { mix: Record<Difficulty, number>; suffix?: string; className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground", className)}>
      {DIFFICULTIES.map((d) => (
        <span key={d} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", DIFF[d].bar)} />
          {DIFFICULTY_LABEL[d]} <span className="font-medium text-foreground tabular-nums">{`${mix[d]}${suffix}`}</span>
        </span>
      ))}
    </div>
  );
}

/** Open a paper's PDF or its answer key in a new tab (the tab opens first, so it isn't taken for a pop-up). */
export async function openPaperFile(id: string, which: keyof PaperLinks) {
  const tab = window.open("", "_blank");
  try {
    const links = await api.get<PaperLinks>(`/papers/${id}/files`);
    if (tab) tab.location.href = links[which].url;
    else window.location.href = links[which].url;
  } catch (e) {
    tab?.close();
    toast.error(errorMessage(e));
  }
}

/** The page for a class's subject in the question papers screen. */
export const subjectHref = (classId: string, subjectId: string, tab?: "questions" | "blueprints") =>
  `/papers?class=${classId}&subject=${subjectId}${tab && tab !== "questions" ? `&tab=${tab}` : ""}`;
