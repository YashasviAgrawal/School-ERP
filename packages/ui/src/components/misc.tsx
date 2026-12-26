"use client";
import * as React from "react";
import { Avatar as AvatarPrimitive, Tooltip as TooltipPrimitive, Popover as PopoverPrimitive, Progress as ProgressPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { cn, initials } from "../lib/utils";

/* Avatar ------------------------------------------------------------------ */
// a round photo, or the person's initials on lime-soft

export function Avatar({
  name,
  src,
  className,
  size = 36,
}: {
  name: string;
  src?: string | null;
  className?: string;
  size?: number;
}) {
  return (
    <AvatarPrimitive.Root
      className={cn("relative inline-flex shrink-0 overflow-hidden rounded-full", className)}
      style={{ width: size, height: size }}
    >
      {src && <AvatarPrimitive.Image src={src} alt={name} className="size-full object-cover" />}
      <AvatarPrimitive.Fallback
        className="flex size-full items-center justify-center bg-primary-soft font-semibold text-primary-soft-foreground"
        style={{ fontSize: Math.max(10, size * 0.36) }}
      >
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/* Tooltip ------------------------------------------------------------------ */
export function Tooltip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <TooltipPrimitive.Provider delayDuration={200}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            sideOffset={6}
            className="z-50 rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-lifted animate-fade-in"
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}

/* Popover ------------------------------------------------------------------ */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export function PopoverContent({ className, align = "start", sideOffset = 6, ...props }: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn("z-50 w-72 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lifted outline-none data-[state=open]:animate-slide-up", className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

/* Progress ----------------------------------------------------------------- */
export function Progress({ value, className, indicatorClassName, color }: { value: number; className?: string; indicatorClassName?: string; color?: string }) {
  return (
    <ProgressPrimitive.Root className={cn("relative h-2 w-full overflow-hidden rounded-full bg-muted", className)} value={value}>
      <ProgressPrimitive.Indicator
        className={cn("h-full rounded-full bg-primary transition-all duration-500", indicatorClassName)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, ...(color ? { background: color } : {}) }}
      />
    </ProgressPrimitive.Root>
  );
}

/* Tabs --------------------------------------------------------------------- */
export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  // a pill-shaped segmented switch; the selected tab is lime
  return <TabsPrimitive.List className={cn("inline-flex h-11 max-w-full items-center gap-1 overflow-x-auto rounded-full bg-muted p-1 text-foreground/80 scrollbar-none", className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors cursor-pointer hover:text-foreground data-[state=active]:bg-primary data-[state=active]:font-semibold data-[state=active]:text-primary-foreground [&_svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}
export function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn("mt-4 outline-none data-[state=active]:animate-fade-in", className)} {...props} />;
}
