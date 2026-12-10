"use client";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarRange, Check, ChevronDown, ChevronRight, History, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { selectYearAction } from "@/server/auth/session-actions";

/**
 * The parent app's year picker (doc: "the student/parent app have a session picker to view past
 * years, read-only"). Past years stay for this browsing session; the app opens in this year.
 */

export type YearOption = { sessionId: string; name: string; current: boolean; classLabel: string | null };
type Props = { studentId: string; childName: string; years: YearOption[]; selected: string | null };

/** Pick a year, then stay on this screen (a detail page goes back to its list, which may not exist that year). */
function usePick(studentId: string) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = React.useTransition();
  const pick = (sessionId: string | null, after?: () => void) =>
    start(async () => {
      await selectYearAction(studentId, sessionId);
      after?.();
      const parts = path.split("/").filter(Boolean);
      if (parts.length > 2) router.push(`/${parts.slice(0, 2).join("/")}`);
      else router.refresh();
    });
  return { pick, pending };
}

function YearSheet({ open, onOpenChange, studentId, childName, years, selected }: Props & { open: boolean; onOpenChange: (v: boolean) => void }) {
  const t = useT();
  const { pick, pending } = usePick(studentId);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-w-[480px]" aria-describedby={undefined}>
        <div className="px-5 pb-6 pt-2" data-testid="year-sheet">
          <SheetTitle className="flex items-center gap-2">
            <CalendarRange className="size-5 text-primary" /> {t.years.pick(childName)}
          </SheetTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t.years.pickHint}</p>
          <ul className="mt-4 grid gap-2">
            {years.map((y) => {
              const on = y.sessionId === selected;
              return (
                <li key={y.sessionId}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => (on ? onOpenChange(false) : pick(y.current ? null : y.sessionId, () => onOpenChange(false)))}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.99] disabled:opacity-60",
                      on ? "border-primary bg-primary/5" : "bg-card hover:bg-muted/50",
                    )}
                  >
                    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", y.current ? "bg-success-soft text-success" : "bg-muted text-foreground/70")}>
                      {y.current ? <CalendarRange className="size-5" /> : <History className="size-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold tabular-nums">{y.name}</span>
                      <span className="block text-[13px] text-muted-foreground">
                        {[y.current ? t.years.thisYear : t.years.readOnly, y.classLabel ? t.common.classLabel(y.classLabel) : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {on && <Check className="size-5 text-primary" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A small chip beside a screen's title: "2026-27 ▾". Shown only when there is a past year to pick. */
export function YearChip(props: Props) {
  const [open, setOpen] = React.useState(false);
  const year = props.years.find((y) => y.sessionId === props.selected);
  if (props.years.length < 2 || !year) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="year-chip"
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold tabular-nums shadow-soft transition active:scale-95",
          year.current ? "bg-card text-foreground" : "border-warning/40 bg-warning-soft text-warning",
        )}
      >
        {year.current ? <CalendarRange className="size-3.5" /> : <History className="size-3.5" />}
        {year.name}
        <ChevronDown className="size-3.5 opacity-70" />
      </button>
      <YearSheet {...props} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** The "School year" row under More. */
export function YearRow(props: Props) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const year = props.years.find((y) => y.sessionId === props.selected);
  if (props.years.length < 2 || !year) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition active:bg-muted" data-testid="year-row">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", year.current ? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" : "bg-warning-soft text-warning")}>
          <History className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{t.years.title}</div>
          <div className="truncate text-[13px] text-muted-foreground">{year.current ? t.years.rowNow(year.name) : t.years.rowPast(year.name)}</div>
        </div>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
      <YearSheet {...props} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Across the top of every screen while a past year is on: what is shown, and the way back. */
export function YearBanner({ studentId, name, classLabel }: { studentId: string; name: string; classLabel: string | null }) {
  const t = useT();
  const { pick, pending } = usePick(studentId);
  return (
    <div role="status" className="mb-4 flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-warning" data-testid="year-banner">
      <History className="size-5 shrink-0" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-sm font-semibold">{t.years.viewing(name)}</p>
        <p className="truncate text-xs opacity-85">{[classLabel ? t.common.classLabel(classLabel) : null, t.years.readOnly].filter(Boolean).join(" · ")}</p>
      </div>
      <Button size="sm" variant="outline" className="shrink-0 border-warning/40 bg-card text-foreground" disabled={pending} onClick={() => pick(null)}>
        <Undo2 /> {t.years.back}
      </Button>
    </div>
  );
}
