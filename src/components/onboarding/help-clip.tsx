"use client";
import * as React from "react";
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarX,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Eye,
  FileDown,
  FileText,
  Hand,
  Inbox,
  Keyboard,
  LayoutGrid,
  LayoutList,
  ListChecks,
  ListOrdered,
  ListTodo,
  Megaphone,
  MessageSquareReply,
  Moon,
  MousePointerClick,
  NotebookPen,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  SquarePen,
  Sun,
  Sunrise,
  UserCheck,
  UserRound,
  Users,
  Zap,
  type LucideIcon,
  CreditCard,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * "A short help clip on each main screen" (doc: ease-of-use guidelines). The
 * clip plays three steps on its own, a few seconds each, like a story: a
 * picture of the thing to tap and one plain line about it. Tap the sides to
 * skip back or ahead; with reduced motion it waits for a tap instead.
 */

type Dict = ReturnType<typeof useT>;
export type HelpTopic =
  | { app: "family"; topic: keyof Dict["help"]["family"] }
  | { app: "teacher"; topic: keyof Dict["help"]["teacher"] };

export const HELP_ICONS: { family: Record<keyof Dict["help"]["family"], LucideIcon[]>; teacher: Record<keyof Dict["help"]["teacher"], LucideIcon[]> } = {
  family: {
    home: [Users, LayoutList, MousePointerClick],
    diary: [NotebookPen, CalendarClock, Eye],
    results: [ClipboardCheck, ChartColumn, FileDown],
    requests: [CalendarPlus, FileText, Bell],
    attendance: [CalendarCheck, CalendarDays, CalendarX],
    notices: [Megaphone, ListChecks, Smartphone],
    timetable: [Sun, CalendarRange, CalendarX],
    fees: [Wallet, CreditCard, ReceiptText],
  },
  teacher: {
    home: [Sunrise, ListTodo, Zap],
    classes: [Users, Search, UserRound],
    timetable: [CalendarClock, MousePointerClick, LayoutGrid],
    requests: [Inbox, MessageSquareReply, CalendarCheck],
    attendance: [UserCheck, Hand, Send],
    diary: [ListTodo, PenLine, Moon],
    marks: [ListOrdered, Keyboard, Send],
    announcements: [SquarePen, CalendarClock, Eye],
  },
};

const STEP_MS = 4500;

export function HelpButton({ help, tone = "default", className }: { help: HelpTopic; tone?: "default" | "onBrand"; className?: string }) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t.help.open}
        title={t.help.open}
        data-testid="help-button"
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-full transition active:scale-95",
          tone === "onBrand" ? "bg-white/15 text-white ring-1 ring-white/25 hover:bg-white/25" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          className,
        )}
      >
        <CircleHelp className="size-5" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="mx-auto max-w-[480px]" aria-describedby={undefined}>
          {open && <HelpClip help={help} onDone={() => setOpen(false)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function useReducedMotion() {
  return React.useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia("(prefers-reduced-motion: reduce)");
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function HelpClip({ help, onDone }: { help: HelpTopic; onDone: () => void }) {
  const t = useT();
  const clip = help.app === "family" ? t.help.family[help.topic] : t.help.teacher[help.topic];
  const icons = help.app === "family" ? HELP_ICONS.family[help.topic] : HELP_ICONS.teacher[help.topic];
  const reduced = useReducedMotion();
  const n = clip.steps.length;
  const [i, setI] = React.useState(0);
  const [ended, setEnded] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [run, setRun] = React.useState(0);
  const playing = !reduced && !paused && !ended;
  const step = clip.steps[i];
  const Icon = icons[i];

  const go = (k: number) => {
    if (k >= n) {
      setEnded(true);
      return;
    }
    setEnded(false);
    setI(Math.max(0, k));
  };
  const replay = () => {
    setI(0);
    setEnded(false);
    setPaused(false);
    setRun((r) => r + 1);
  };

  return (
    <div className="px-5 pb-5 pt-1" data-testid="help-clip">
      <SheetTitle className="pr-8">{t.help.title(clip.title)}</SheetTitle>

      {/* progress, one bar a step */}
      <div className="mt-4 flex gap-1.5" aria-hidden>
        {clip.steps.map((s, k) => (
          <span key={s.t} className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
            {k < i || ended || (reduced && k === i) ? (
              <span className="block h-full w-full rounded-full bg-primary" />
            ) : k === i ? (
              <span
                key={`${run}-${i}`}
                className="block h-full w-full origin-left rounded-full bg-primary animate-clip-fill"
                style={{ animationDuration: `${STEP_MS}ms`, animationPlayState: playing ? "running" : "paused" }}
                onAnimationEnd={() => go(i + 1)}
              />
            ) : null}
          </span>
        ))}
      </div>

      <div className="brand-gradient relative mt-3 flex aspect-[16/9] items-center justify-center overflow-hidden rounded-3xl">
        <div aria-hidden className="absolute -right-10 -top-12 size-44 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="absolute -bottom-16 -left-8 size-44 rounded-full bg-black/10 blur-2xl" />
        <span className="absolute left-4 top-3 text-xs font-semibold tabular-nums opacity-85">
          {i + 1} / {n}
        </span>
        <div key={`${run}-${i}`} className="relative motion-safe:animate-clip-pop" aria-hidden>
          <span className="absolute inset-0 rounded-[28px] bg-white/35 motion-safe:animate-clip-ring" />
          <span className="relative flex size-24 items-center justify-center rounded-[28px] bg-white text-primary shadow-lifted">
            <Icon className="size-11" strokeWidth={1.8} />
          </span>
          <span className="absolute -bottom-2 -right-2 size-8 motion-safe:animate-clip-press motion-reduce:hidden">
            <span className="absolute inset-0 rounded-full bg-white/60" />
            <span className="absolute inset-[7px] rounded-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.3)]" />
          </span>
        </div>
        {/* tap the sides to move, like a story */}
        <button type="button" aria-label={t.help.prev} onClick={() => go(i - 1)} disabled={i === 0 && !ended} className="absolute inset-y-0 left-0 w-1/3 outline-none" />
        <button type="button" aria-label={t.help.next} onClick={() => go(i + 1)} className="absolute inset-y-0 right-0 w-1/3 outline-none" />
      </div>

      <div key={`${run}-${i}-text`} className="min-h-[4.5rem] px-1 pt-4 motion-safe:animate-slide-up" aria-live="polite">
        <h3 className="text-lg font-semibold tracking-tight">{step.t}</h3>
        <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{step.b}</p>
      </div>

      <div className="mt-4 flex items-center gap-2">
        {ended ? (
          <>
            <Button variant="outline" size="lg" className="flex-1" onClick={replay}>
              <RotateCcw /> {t.help.again}
            </Button>
            <Button size="lg" className="flex-1" onClick={onDone} autoFocus>
              {t.help.done}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => go(i - 1)} disabled={i === 0} aria-label={t.help.prev}>
              <ChevronLeft className="size-5" />
            </Button>
            {!reduced && (
              <Button variant="outline" size="icon" className="size-11 rounded-full" onClick={() => setPaused((p) => !p)} aria-label={paused ? t.help.play : t.help.pause}>
                {paused ? <Play className="size-5" /> : <Pause className="size-5" />}
              </Button>
            )}
            {i === n - 1 ? (
              <Button size="lg" className="ml-auto h-11 rounded-full px-6" onClick={onDone}>
                {t.help.done}
              </Button>
            ) : (
              <Button size="lg" className="ml-auto h-11 rounded-full px-5" onClick={() => go(i + 1)}>
                {t.tour.next}
                <ChevronRight />
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
