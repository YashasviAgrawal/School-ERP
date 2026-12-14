"use client";
import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronRight,
  Clock,
  Ellipsis,
  House,
  Inbox,
  Megaphone,
  NotebookPen,
  PenLine,
  Send,
  Sparkles,
  Sunrise,
} from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { finishTourAction } from "@/server/core/onboarding/actions";

/**
 * The three-screen tour on first launch (doc: ease-of-use guidelines). Each
 * screen is a small animated picture of the real app with one line of plain
 * words under it. It opens once per app; "Take the tour" under More replays it.
 */

export type TourApp = "teacher" | "family";
export type TourKid = { id: string; firstName: string; photoUrl: string | null };
type T = ReturnType<typeof useT>;
type Slide = { key: string; title: string; body: string; scene: React.ReactNode };

/** Shown on its own on the first visit; finishing or skipping remembers it for this app. */
export function FirstLaunchTour({ app, kids }: { app: TourApp; kids?: TourKid[] }) {
  const [open, setOpen] = React.useState(true);
  if (!open) return null;
  return <TourDialog app={app} kids={kids} onClose={() => setOpen(false)} remember />;
}

/** "Take the tour" under More: the same three screens, any time. */
export function TourReplay({ app, kids }: { app: TourApp; kids?: TourKid[] }) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition active:bg-muted">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium">{t.tour.replay}</div>
          <div className="truncate text-[13px] text-muted-foreground">{t.tour.replayHint}</div>
        </div>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
      {open && <TourDialog app={app} kids={kids} onClose={() => setOpen(false)} />}
    </>
  );
}

export function TourDialog({ app, kids = [], onClose, remember = false }: { app: TourApp; kids?: TourKid[]; onClose: () => void; remember?: boolean }) {
  const t = useT();
  const slides = useSlides(app, kids, t);
  const [i, setI] = React.useState(0);
  const last = i === slides.length - 1;
  const slide = slides[i];
  const startX = React.useRef<number | null>(null);

  const finish = () => {
    if (remember) void finishTourAction(app);
    onClose();
  };
  const go = (k: number) => setI(Math.min(Math.max(k, 0), slides.length - 1));

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && finish()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[rgb(15_17_35/0.55)] backdrop-blur-sm data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby="tour-body"
          data-testid="tour"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(i + 1);
            if (e.key === "ArrowLeft") go(i - 1);
          }}
          className="fixed inset-y-0 left-1/2 z-50 flex w-full max-w-[480px] -translate-x-1/2 flex-col bg-background outline-none data-[state=open]:animate-fade-in"
        >
          <div className="flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),1rem)]">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" /> {t.tour.label} · {t.tour.step(i + 1, slides.length)}
            </span>
            <button onClick={finish} className={cn("h-9 rounded-full px-3 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground", last && "invisible")}>
              {t.tour.skip}
            </button>
          </div>

          <div
            className="flex min-h-0 flex-1 touch-pan-y select-none flex-col"
            onPointerDown={(e) => (startX.current = e.clientX)}
            onPointerUp={(e) => {
              if (startX.current == null) return;
              const dx = e.clientX - startX.current;
              startX.current = null;
              if (dx < -50) go(i + 1);
              else if (dx > 50) go(i - 1);
            }}
          >
            <div className="brand-gradient relative mx-5 mt-4 min-h-[300px] flex-1 overflow-hidden rounded-[28px] shadow-lifted sm:max-h-[400px]">
              <div aria-hidden className="absolute -right-16 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
              <div aria-hidden className="absolute -bottom-20 -left-10 size-56 rounded-full bg-black/10 blur-2xl" />
              {/* keyed so each screen's picture plays from the start */}
              <div key={slide.key} aria-hidden className="absolute inset-0 flex flex-col justify-center gap-2.5 p-5">
                {slide.scene}
              </div>
            </div>
            <div key={slide.key} className="px-7 pb-2 pt-7 text-center motion-safe:animate-slide-up">
              <DialogPrimitive.Title className="text-[22px] font-semibold leading-snug tracking-tight">{slide.title}</DialogPrimitive.Title>
              <p id="tour-body" className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
                {slide.body}
              </p>
            </div>
          </div>

          <div className="px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-3">
            <div className="flex justify-center gap-1.5" role="tablist" aria-label={t.tour.label}>
              {slides.map((s, k) => (
                <button
                  key={s.key}
                  role="tab"
                  aria-selected={k === i}
                  aria-label={t.tour.step(k + 1, slides.length)}
                  onClick={() => go(k)}
                  className={cn("h-2 rounded-full transition-all duration-300", k === i ? "w-6 bg-primary" : "w-2 bg-muted-foreground/25 hover:bg-muted-foreground/40")}
                />
              ))}
            </div>
            <div className="mt-5 flex gap-3">
              {i > 0 && (
                <Button variant="outline" size="xl" className="px-4" onClick={() => go(i - 1)} aria-label={t.tour.back}>
                  <ArrowLeft className="size-5" />
                </Button>
              )}
              <Button size="xl" className="flex-1" onClick={last ? finish : () => go(i + 1)} autoFocus>
                {last ? t.tour.start : t.tour.next}
                {!last && <ArrowRight className="size-5" />}
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function useSlides(app: TourApp, kids: TourKid[], t: T): Slide[] {
  if (app === "teacher") {
    const S = t.tour.teacher;
    return [
      { key: "today", ...S.today, scene: <TeacherToday t={t} /> },
      { key: "attendance", ...S.attendance, scene: <TeacherAttendance t={t} /> },
      { key: "work", ...S.work, scene: <TeacherWork t={t} /> },
    ];
  }
  const S = t.tour.family;
  const first = kids[0]?.firstName ?? t.tour.mock.students.split(",")[0];
  return [
    { key: "today", ...S.today, scene: <FamilyToday t={t} name={first} photo={kids[0]?.photoUrl ?? null} /> },
    // with brothers and sisters the second screen is the child bar; with one child, the tabs
    kids.length > 1 ? { key: "children", ...S.children, scene: <FamilyChildren t={t} kids={kids} /> } : { key: "tabs", ...S.tabs, scene: <FamilyTabs t={t} /> },
    { key: "leave", ...S.leave, scene: <FamilyLeave t={t} /> },
  ];
}

/* ----------------------------------------------------------------------- */
/* Picture parts                                                            */
/* ----------------------------------------------------------------------- */

const at = (ms: number): React.CSSProperties => ({ animationDelay: `${ms}ms` });
const CARD = "flex items-center gap-3 rounded-2xl bg-card p-3 text-card-foreground shadow-[0_10px_30px_-12px_rgb(0_0_0/0.35)]";

function Rise({ delay, className, children }: { delay: number; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("motion-safe:animate-tour-rise", className)} style={at(delay)}>
      {children}
    </div>
  );
}

/** A finger tap: it comes in, presses once (a ring spreads out) and goes, leaving the result in view. */
const PRESS = 600;
function Tap({ delay, className }: { delay: number; className?: string }) {
  return (
    <span className={cn("pointer-events-none absolute z-10 size-7 motion-reduce:hidden", className)}>
      <span className="absolute inset-0 rounded-full bg-white/80 opacity-0 motion-safe:animate-tour-ring" style={at(delay + PRESS)} />
      <span className="absolute inset-[7px] rounded-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.3)] ring-1 ring-black/10 motion-safe:animate-tour-finger" style={at(delay)} />
    </span>
  );
}

/** One thing turning into another part-way through, as it does after a tap. */
function Swap({ from, to, delay, className }: { from: React.ReactNode; to: React.ReactNode; delay: number; className?: string }) {
  return (
    <span className={cn("inline-grid", className)}>
      <span className="col-start-1 row-start-1 motion-safe:animate-tour-out motion-reduce:invisible" style={at(delay)}>
        {from}
      </span>
      <span className="col-start-1 row-start-1 motion-safe:animate-tour-in" style={at(delay)}>
        {to}
      </span>
    </span>
  );
}

const SUBJECT = { maths: "#6366f1", english: "#0ea5e9", science: "#10b981", hindi: "#f59e0b" } as const;

function Chip({ name, color }: { name: string; color: string }) {
  return (
    <span className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium" style={{ background: `color-mix(in oklab, ${color} 14%, transparent)` }}>
      <span className="size-1.5 rounded-full" style={{ background: color }} />
      {name}
    </span>
  );
}

function IconDot({ icon: Icon, className }: { icon: React.ElementType; className?: string }) {
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", className)}>
      <Icon className="size-4" />
    </span>
  );
}

/* ----------------------------------------------------------------------- */
/* Family                                                                   */
/* ----------------------------------------------------------------------- */

function FamilyToday({ t, name, photo }: { t: T; name: string; photo: string | null }) {
  const M = t.tour.mock;
  return (
    <>
      <Rise delay={60} className="flex items-center gap-3 rounded-2xl bg-white/15 p-3 ring-1 ring-white/25 backdrop-blur">
        <Avatar name={name} src={photo} size={40} className="ring-white/30" />
        <div className="leading-tight">
          <div className="text-[11px] opacity-85">{t.common.today}</div>
          <div className="font-semibold">{name}</div>
        </div>
      </Rise>
      <Rise delay={240} className={CARD}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success text-white">
          <Check className="size-4" strokeWidth={3} />
        </span>
        <span className="text-sm font-semibold">{t.home.inSchool(name)}</span>
      </Rise>
      <Rise delay={420} className={CARD}>
        <IconDot icon={Clock} className="bg-info-soft text-info" />
        <div className="flex flex-wrap gap-1">
          <Chip name={M.maths} color={SUBJECT.maths} />
          <Chip name={M.english} color={SUBJECT.english} />
          <Chip name={M.science} color={SUBJECT.science} />
        </div>
      </Rise>
      <Rise delay={600} className={CARD}>
        <IconDot icon={NotebookPen} className="bg-primary/10 text-primary" />
        <div className="min-w-0 leading-tight">
          <div className="text-[11px] text-muted-foreground">
            {t.diaryType.homework} · {M.maths}
          </div>
          <div className="truncate text-sm font-medium">{M.homework}</div>
        </div>
      </Rise>
      <Rise delay={780} className={CARD}>
        <IconDot icon={Megaphone} className="bg-warning-soft text-warning" />
        <span className="truncate text-sm font-medium">{M.fair}</span>
      </Rise>
    </>
  );
}

function FamilyChildren({ t, kids }: { t: T; kids: TourKid[] }) {
  const shown = kids.slice(0, 3);
  const SWITCH = 1500;
  return (
    <>
      <Rise delay={60} className="flex gap-2 overflow-hidden rounded-2xl bg-card p-2 text-card-foreground shadow-lifted">
        {shown.map((k, idx) => (
          <div key={k.id} className="relative flex shrink-0 items-center gap-2 rounded-xl border py-1 pl-1 pr-3">
            {idx === 0 && <span className="absolute inset-0 rounded-xl bg-primary/12 ring-2 ring-primary motion-safe:animate-tour-out motion-reduce:hidden" style={at(SWITCH)} />}
            {idx === 1 && <span className="absolute inset-0 rounded-xl bg-primary/12 ring-2 ring-primary motion-safe:animate-tour-in" style={at(SWITCH)} />}
            <Avatar name={k.firstName} src={k.photoUrl} size={30} className="relative" />
            <span className="relative text-sm font-semibold">{k.firstName}</span>
            {idx === 1 && <Tap delay={SWITCH - PRESS} className="-bottom-2 right-0" />}
          </div>
        ))}
      </Rise>
      <Rise delay={300} className={cn(CARD, "flex-col items-stretch gap-2")}>
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{t.common.today}</div>
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success text-white">
            <Check className="size-4" strokeWidth={3} />
          </span>
          <Swap delay={SWITCH} className="text-sm font-semibold" from={t.home.inSchool(shown[0].firstName)} to={t.home.inSchool(shown[1].firstName)} />
        </div>
      </Rise>
      <Rise delay={480} className={CARD}>
        <IconDot icon={NotebookPen} className="bg-primary/10 text-primary" />
        <Swap delay={SWITCH} className="text-sm font-medium" from={`${t.diaryType.homework} · ${t.tour.mock.maths}`} to={`${t.diaryType.homework} · ${t.tour.mock.english}`} />
      </Rise>
    </>
  );
}

function FamilyTabs({ t }: { t: T }) {
  const tabs = [
    { icon: House, label: t.nav.home, lit: null },
    { icon: NotebookPen, label: t.nav.diary, lit: 700 },
    { icon: Award, label: t.nav.results, lit: 1150 },
    { icon: Inbox, label: t.nav.requests, lit: 1600 },
    { icon: Ellipsis, label: t.nav.more, lit: null },
  ];
  return (
    <>
      <Rise delay={60} className={cn(CARD, "flex-col items-stretch gap-2.5")}>
        <div className="h-2.5 w-2/5 rounded-full bg-muted" />
        <div className="h-2.5 w-4/5 rounded-full bg-muted" />
        <div className="h-2.5 w-3/5 rounded-full bg-muted" />
      </Rise>
      <Rise delay={200} className={cn(CARD, "flex-col items-stretch gap-2.5")}>
        <div className="h-2.5 w-1/3 rounded-full bg-muted" />
        <div className="h-2.5 w-2/3 rounded-full bg-muted" />
      </Rise>
      <Rise delay={360} className="mt-3 grid grid-cols-5 rounded-2xl bg-card p-1.5 text-card-foreground shadow-lifted">
        {tabs.map((x) => (
          <div key={x.label} className="relative flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium text-muted-foreground">
            {x.lit != null && <span className="absolute inset-0 rounded-xl bg-primary/12 ring-1 ring-primary/40 motion-safe:animate-tour-in" style={at(x.lit)} />}
            <x.icon className={cn("relative size-5", x.lit != null && "text-primary")} />
            <span className={cn("relative max-w-full truncate px-0.5", x.lit != null && "text-primary")}>{x.label}</span>
          </div>
        ))}
      </Rise>
    </>
  );
}

function Step({ n, delay, children, tap }: { n: number; delay: number; children: React.ReactNode; tap?: boolean }) {
  return (
    <Rise delay={delay} className={cn(CARD, "relative")}>
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{n}</span>
      {children}
      {tap && <Tap delay={delay + 450} className="-bottom-1.5 right-6" />}
    </Rise>
  );
}

function FamilyLeave({ t }: { t: T }) {
  const M = t.tour.mock;
  return (
    <>
      <Step n={1} delay={60} tap>
        <IconDot icon={Inbox} className="bg-primary/10 text-primary" />
        <span className="text-sm font-semibold">{t.nav.requests}</span>
      </Step>
      <Step n={2} delay={700} tap>
        <IconDot icon={CalendarPlus} className="bg-success-soft text-success" />
        <span className="text-sm font-semibold">{t.requests.applyLeave}</span>
      </Step>
      <Step n={3} delay={1340}>
        <IconDot icon={CalendarDays} className="bg-info-soft text-info" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold">{M.days}</div>
          <div className="text-xs text-muted-foreground">{M.sick}</div>
        </div>
        <Swap
          delay={2000}
          from={<span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">···</span>}
          to={
            <span className="flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-success">
              <Check className="size-3.5" strokeWidth={3} /> {M.sent}
            </span>
          }
        />
      </Step>
    </>
  );
}

/* ----------------------------------------------------------------------- */
/* Teacher                                                                  */
/* ----------------------------------------------------------------------- */

function TeacherToday({ t }: { t: T }) {
  const M = t.tour.mock;
  const H = t.teacher.home;
  return (
    <>
      <Rise delay={60} className="flex items-center gap-3 rounded-2xl bg-white/15 p-3 ring-1 ring-white/25 backdrop-blur">
        <Sunrise className="size-6" />
        <span className="font-semibold">{H.lessonsLeft(3)}</span>
      </Rise>
      <Rise delay={240} className={cn(CARD, "flex-col items-stretch gap-2")}>
        {[
          { s: M.maths, c: SUBJECT.maths, cls: "7-B", time: "09:00" },
          { s: M.science, c: SUBJECT.science, cls: "8-A", time: "10:40" },
        ].map((l) => (
          <div key={l.s} className="flex items-center gap-2.5">
            <span className="h-8 w-1 rounded-full" style={{ background: l.c }} />
            <div className="flex-1 leading-tight">
              <div className="text-sm font-semibold">{l.s}</div>
              <div className="text-xs text-muted-foreground">{t.common.classLabel(l.cls)}</div>
            </div>
            <span className="text-xs font-medium tabular-nums text-muted-foreground">{l.time}</span>
          </div>
        ))}
      </Rise>
      <Rise delay={420} className={cn(CARD, "relative")}>
        <IconDot icon={CalendarCheck} className="bg-success-soft text-success" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-sm font-semibold">{H.attendance}</div>
          <div className="text-xs text-warning">{H.notTaken}</div>
        </div>
        <span className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">{H.markNow}</span>
        <Tap delay={1000} className="-bottom-1 right-5" />
      </Rise>
      <Rise delay={600} className={CARD}>
        <IconDot icon={PenLine} className="bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" />
        <span className="flex-1 text-sm font-semibold">{H.toEnter(12)}</span>
        <span className="text-xs font-semibold text-primary">{H.enter}</span>
      </Rise>
    </>
  );
}

function TeacherAttendance({ t }: { t: T }) {
  const names = t.tour.mock.students.split(",");
  const TAP = 1500;
  const dot = (tone: "present" | "absent") => (
    <span className={cn("flex size-7 items-center justify-center rounded-full text-[11px] font-bold text-white", tone === "present" ? "bg-success" : "bg-danger")}>
      {t.statusShort[tone]}
    </span>
  );
  return (
    <>
      <Rise delay={60} className="rounded-2xl bg-card p-1.5 text-card-foreground shadow-lifted">
        {names.map((n, k) => (
          <div key={n} className="relative flex items-center gap-2.5 rounded-xl px-2 py-1.5">
            {k === 2 && <span className="absolute inset-0 rounded-xl bg-danger-soft motion-safe:animate-tour-in" style={at(TAP)} />}
            <span className="relative w-4 text-right text-xs tabular-nums text-muted-foreground">{k + 1}</span>
            <Avatar name={n} size={28} className="relative" />
            <span className="relative flex-1 text-sm font-medium">{n}</span>
            <span className="relative">{k === 2 ? <Swap delay={TAP} from={dot("present")} to={dot("absent")} /> : dot("present")}</span>
            {k === 2 && <Tap delay={TAP - PRESS} className="right-1.5 top-1.5" />}
          </div>
        ))}
      </Rise>
      <Rise delay={240} className={cn(CARD, "justify-between")}>
        <Swap
          delay={TAP}
          className="text-sm font-medium"
          from={<span>{`${names.length} ${t.status.present}`}</span>}
          to={
            <span>
              {`${names.length - 1} ${t.status.present} · `}
              <span className="text-danger">{`1 ${t.status.absent}`}</span>
            </span>
          }
        />
        <span className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
          <Send className="size-3.5" /> {t.teacher.att.submitShort}
        </span>
      </Rise>
    </>
  );
}

function TeacherWork({ t }: { t: T }) {
  const M = t.tour.mock;
  const names = M.students.split(",");
  const marks = ["18", "15", "AB"];
  return (
    <>
      <Rise delay={60} className={cn(CARD, "flex-col items-stretch gap-1.5")}>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{t.diaryType.homework}</span>
          <span className="text-xs text-muted-foreground">
            {M.maths} · {t.common.classLabel("7-B")}
          </span>
          <Send className="ml-auto size-4 text-primary" />
        </div>
        <div className="text-sm font-medium">{M.homework}</div>
      </Rise>
      <Rise delay={380} className="rounded-2xl bg-card p-2 text-card-foreground shadow-lifted">
        <div className="flex items-center gap-2 px-1.5 pb-1.5 pt-0.5">
          <PenLine className="size-4 text-amber-600" />
          <span className="text-sm font-semibold">{t.teacher.mk.enterMarks}</span>
          <span className="ml-auto text-xs text-muted-foreground">/ 20</span>
        </div>
        {marks.map((m, k) => (
          <div key={m} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1">
            <Avatar name={names[k]} size={26} />
            <span className="flex-1 text-sm font-medium">{names[k]}</span>
            <span className="flex h-8 w-14 items-center justify-center rounded-lg border bg-background text-sm font-semibold tabular-nums">
              <span className={cn("motion-safe:animate-tour-in", m === "AB" && "text-danger")} style={at(800 + k * 450)}>
                {m}
              </span>
            </span>
          </div>
        ))}
      </Rise>
    </>
  );
}
