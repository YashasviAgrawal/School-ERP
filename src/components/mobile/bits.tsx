import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HelpButton, type HelpTopic } from "@/components/onboarding/help-clip";

/** "Today" card used on teacher & family home screens. */
export function TodayCard({
  title,
  icon: Icon,
  href,
  action,
  tone = "primary",
  children,
  className,
}: {
  title: string;
  icon?: LucideIcon;
  href?: string;
  action?: string;
  tone?: "primary" | "success" | "danger" | "warning" | "info";
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    primary: "bg-primary/10 text-primary",
    success: "bg-success-soft text-success",
    danger: "bg-danger-soft text-danger",
    warning: "bg-warning-soft text-warning",
    info: "bg-info-soft text-info",
  };
  return (
    <section className={cn("rounded-2xl border bg-card p-4 shadow-soft", className)}>
      <div className="mb-3 flex items-center gap-2.5">
        {Icon && (
          <span className={cn("flex size-8 items-center justify-center rounded-lg", tones[tone])}>
            <Icon className="size-4" />
          </span>
        )}
        <h2 className="flex-1 text-[15px] font-semibold tracking-tight">{title}</h2>
        {href && (
          <Link href={href} className="flex items-center text-xs font-medium text-primary">
            {action ?? "See all"} <ChevronRight className="size-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function MobileEmpty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-muted/60 px-3.5 py-3 text-sm text-muted-foreground">{children}</p>;
}

export function ListRow({
  href,
  icon: Icon,
  title,
  subtitle,
  right,
  tone,
}: {
  href?: string;
  icon?: LucideIcon;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  tone?: string;
}) {
  const body = (
    <>
      {Icon && (
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/80", tone)}>
          <Icon className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-medium">{title}</div>
        {subtitle && <div className="truncate text-[13px] text-muted-foreground">{subtitle}</div>}
      </div>
      {right ?? (href ? <ChevronRight className="size-4 text-muted-foreground" /> : null)}
    </>
  );
  const cls = "flex items-center gap-3 px-1 py-2.5";
  return href ? (
    <Link href={href} className={cn(cls, "rounded-xl transition active:bg-muted")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex items-center justify-between px-1">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{children}</h2>
      {action}
    </div>
  );
}

export function MobilePageTitle({
  title,
  subtitle,
  action,
  help,
}: {
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  /** the main screens carry a short help clip (doc: ease-of-use guidelines) */
  help?: HelpTopic;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3 pt-1">
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {help && <HelpButton help={help} className="-my-1 size-8" />}
        </div>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
