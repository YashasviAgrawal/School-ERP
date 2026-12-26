import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/utils";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "bg-muted text-foreground/80",
        primary: "bg-primary-soft text-primary-soft-foreground",
        success: "bg-success-soft text-primary-soft-foreground",
        danger: "bg-danger-soft text-danger-ink",
        warning: "bg-warning-soft text-warning-ink",
        info: "bg-muted text-foreground/80",
        outline: "border border-input text-foreground/80",
        solid: "bg-foreground text-background",
        /** a count that needs action (fees due, registers to mark): the only orange fill */
        count: "min-w-5 justify-center bg-warning px-1.5 font-semibold text-black",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

/** The dot beside a badge's word: green for good, orange for attention, red for overdue or wrong. */
const DOT = {
  neutral: "bg-muted-foreground",
  primary: "bg-success",
  success: "bg-success",
  danger: "bg-danger",
  warning: "bg-warning",
  info: "bg-warning",
  outline: "bg-muted-foreground",
  solid: "bg-background",
  count: "bg-black",
} as const;

export function Badge({
  className,
  tone,
  dot,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone ?? "neutral"])} />}
      {props.children}
    </span>
  );
}
