import * as React from "react";
import { AlertTriangle, CircleCheck, Info, OctagonAlert } from "lucide-react";
import { cn } from "../lib/utils";
import { Badge } from "./badge";

/*
 * The School Growth Lab brand pieces: the Seed S (two half-discs that make an
 * S and a seed), the large Seed device for deep green cards, and the fixed
 * words for fee states. Drawn here from the logo's geometry; the kit's own
 * SVG files can replace the paths without changing any caller.
 */

const TONES = {
  /** lime over deep green (white in dark mode): on white or page grey */
  full: { top: "var(--primary)", bottom: "var(--logo-ink)" },
  /** lime over white: on deep green or black */
  "on-dark": { top: "#9dd32a", bottom: "#ffffff" },
  /** deep green over ink: on lime */
  "on-lime": { top: "#14532d", bottom: "#0a0a0a" },
} as const;
type Tone = keyof typeof TONES;

/** The Seed S symbol alone. At least 16px tall on screen. */
export function SeedSymbol({ className, tone = "full" }: { className?: string; tone?: Tone }) {
  const t = TONES[tone];
  return (
    <svg viewBox="0 0 46 100" className={cn("h-6 w-auto shrink-0", className)} aria-hidden>
      <path d="M25 0A25 25 0 0 0 25 50Z" fill={t.top} />
      <path d="M21 50A25 25 0 0 1 21 100Z" fill={t.bottom} />
    </svg>
  );
}

/** The lockup: the symbol and "school growth lab" in lowercase. At least 24px tall. */
export function Logo({ className, tone = "full", symbolOnly }: { className?: string; tone?: Tone; symbolOnly?: boolean }) {
  const ink = tone === "full" ? "text-logo-ink" : tone === "on-dark" ? "text-white" : "text-[#14532d]";
  return (
    <span className={cn("inline-flex items-center gap-2", className)} aria-label="school growth lab" role="img">
      <SeedSymbol tone={tone} className="h-[1.6em]" />
      {!symbolOnly && <span className={cn("whitespace-nowrap font-medium tracking-[-0.03em]", ink)}>school growth lab</span>}
    </span>
  );
}

/**
 * The brand device: the symbol's two half-discs drawn large and cropped by the
 * edge of a deep green card. One per layout, never behind text: put it in a
 * card with `relative overflow-hidden` and keep the text clear of it.
 */
export function SeedDevice({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 46 100" className={cn("pointer-events-none absolute h-[150%] w-auto", className)} aria-hidden>
      <path d="M25 0A25 25 0 0 0 25 50Z" fill="#9dd32a" />
      <path d="M21 50A25 25 0 0 1 21 100Z" fill="#0e3b20" />
    </svg>
  );
}

/** A small lime-soft pill above a headline that names the section. */
export function Eyebrow({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("inline-flex rounded-full bg-primary-soft px-2.5 py-0.5 text-caption text-primary-soft-foreground", className)} {...props} />;
}

/** The lime marker behind one or two words of a headline. One per headline. */
export function Highlight({ className, ...props }: React.ComponentProps<"mark">) {
  return <mark className={cn("rounded-md bg-primary px-1 text-primary-foreground [box-decoration-break:clone]", className)} {...props} />;
}

/** The four fixed fee words, the same on every screen and in the parent app. */
export type FeeState = "paid" | "part_paid" | "due" | "overdue" | "waived";
const FEE: Record<FeeState, { label: string; tone: "success" | "warning" | "info" | "danger" | "neutral" }> = {
  paid: { label: "Paid", tone: "success" },
  part_paid: { label: "Part paid", tone: "warning" },
  due: { label: "Due", tone: "info" },
  overdue: { label: "Overdue", tone: "danger" },
  waived: { label: "Waived", tone: "neutral" },
};

/** Paid, Part paid, Due or Overdue (and Waived), with a dot as well as a colour. */
export function FeeStatus({ state, className }: { state: FeeState; className?: string }) {
  const f = FEE[state];
  return (
    <Badge tone={f.tone} dot className={className}>
      {f.label}
    </Badge>
  );
}

const ALERT = {
  warning: { box: "bg-warning-soft text-warning-ink", icon: AlertTriangle },
  danger: { box: "bg-danger-soft text-danger-ink", icon: OctagonAlert },
  success: { box: "bg-primary-soft text-primary-soft-foreground", icon: CircleCheck },
  info: { box: "bg-muted text-foreground", icon: Info },
} as const;

/**
 * A message inside a page: what happened or what needs the person, and what
 * to do next, with one small action at the end.
 */
export function Alert({
  tone = "info",
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof ALERT;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const a = ALERT[tone];
  const Icon = a.icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] px-4 py-3 text-sm", a.box, className)}
    >
      <Icon className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <span className="font-semibold">{title} </span>}
        {children}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
