"use client";
import { AppShell, SchoolMark } from "@erp/ui/shell";
import { ADMIN_NAV } from "@/lib/nav";

/**
 * The admin panel's frame. Until sign-in arrives (Module 3) it shows the
 * school as "Your school"; then the school, its brand colour, the person and
 * their permissions come from the session.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      brand={
        <div className="flex items-center gap-3">
          <SchoolMark name="Your School" />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">Your school</div>
            <div className="truncate text-xs text-muted-foreground">Admin panel</div>
          </div>
        </div>
      }
      nav={ADMIN_NAV}
      user={{ name: "School admin", roleLabel: "Setting up" }}
      searchPlaceholder="Search pages…"
      footer={<span>School ERP · admin panel</span>}
    >
      {children}
    </AppShell>
  );
}
