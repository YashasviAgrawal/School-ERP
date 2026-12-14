import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id="vps-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b4cf0" />
          <stop offset="1" stopColor="#a64bf4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#vps-g)" />
      <path d="M18 22l14 22 14-22" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="17" r="4" fill="#fff" />
    </svg>
  );
}

export function Logo({ href = "/", subtitle = "School ERP", className }: { href?: string; subtitle?: string; className?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">VPS</div>
        <div className="text-[11px] text-muted-foreground">{subtitle}</div>
      </div>
    </Link>
  );
}

/** A school's logo (image) or a monogram tile in the school's brand colour. */
export function SchoolMark({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={name} className={cn("size-9 rounded-xl object-cover", className)} />;
  }
  const letters = name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <div className={cn("brand-gradient flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold shadow-sm", className)}>
      {letters || "S"}
    </div>
  );
}
