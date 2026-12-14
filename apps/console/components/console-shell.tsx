"use client";
import { AppShell, Wordmark } from "@erp/ui/shell";
import { CONSOLE_NAV } from "@/lib/nav";

/** The platform console's frame: the product's own mark, not a school's. */
export function ConsoleShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      brand={<Wordmark title="School ERP" subtitle="Platform console" />}
      nav={CONSOLE_NAV}
      user={{ name: "Platform admin", roleLabel: "Setting up" }}
      searchPlaceholder="Search pages…"
      footer={<span>School ERP · platform console</span>}
    >
      {children}
    </AppShell>
  );
}
