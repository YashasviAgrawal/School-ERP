"use client";
import * as React from "react";
import { cn } from "../lib/utils";

/** The product mark: an open book under a rising arc, on the brand gradient. */
export function LogoMark({ className }: { className?: string }) {
  const id = React.useId();
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8 shrink-0", className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5b4cf0" />
          <stop offset="1" stopColor="#a64bf4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${id})`} />
      <path d="M14 42c6-3 12-3 18 1 6-4 12-4 18-1V24c-6-3-12-3-18 1-6-4-12-4-18-1z" fill="#fff" fillOpacity=".95" />
      <path d="M32 25v18" stroke="#6d4cf2" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="32" cy="14" r="4" fill="#fff" />
    </svg>
  );
}

export function Wordmark({ title, subtitle, className }: { title: string; subtitle?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[15px] font-semibold tracking-tight">{title}</div>
        {subtitle && <div className="truncate text-[11px] text-muted-foreground">{subtitle}</div>}
      </div>
    </div>
  );
}

/** A school's logo, or a monogram tile in the school's brand colour. */
export function SchoolMark({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  // a logo that can't be loaded falls back to the letters, not a broken image
  const [failed, setFailed] = React.useState<string | null>(null);
  if (logoUrl && failed !== logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt={name} onError={() => setFailed(logoUrl)} className={cn("size-9 shrink-0 rounded-xl object-cover", className)} />;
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
