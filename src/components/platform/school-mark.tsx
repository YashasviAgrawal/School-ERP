import { cn, initials, readableOn } from "@/lib/utils";

/** School logo, or its initials on the brand colour. */
export function SchoolBadge({ name, color, logoUrl, size = 40, className }: { name: string; color: string; logoUrl?: string | null; size?: number; className?: string }) {
  if (logoUrl)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cn("shrink-0 rounded-xl border bg-white object-contain p-1", className)} style={{ width: size, height: size }} />;
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center rounded-xl font-semibold", className)}
      style={{ width: size, height: size, background: color, color: readableOn(color), fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  );
}

export const SCHOOL_STATUS = {
  active: { label: "Live", tone: "success" as const },
  onboarding: { label: "Onboarding", tone: "warning" as const },
  suspended: { label: "Suspended", tone: "danger" as const },
};
