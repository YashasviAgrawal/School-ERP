"use client";
import * as React from "react";
import { cn, schoolColorStyle } from "../lib/utils";
import { Logo, SeedSymbol } from "../components/brand";

/** The product mark: the Seed S of School Growth Lab. */
export function LogoMark({ className }: { className?: string }) {
  return <SeedSymbol className={cn("size-8", className)} />;
}

/** The product lockup with what this surface is under it ("Platform console"). */
export function Wordmark({ subtitle, className }: { title?: string; subtitle?: string; className?: string }) {
  return (
    <div className={cn("min-w-0 leading-tight", className)}>
      <Logo className="text-[19px]" />
      {subtitle && <div className="mt-1.5 truncate text-xs text-muted-foreground">{subtitle}</div>}
    </div>
  );
}

/** A school's logo, or a monogram tile in the school's brand colour (`color`, or the one around it). */
export function SchoolMark({ name, logoUrl, color, className }: { name: string; logoUrl?: string | null; color?: string | null; className?: string }) {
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
    <div style={schoolColorStyle(color)} className={cn("brand-gradient flex size-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold", className)}>
      {letters || "S"}
    </div>
  );
}
