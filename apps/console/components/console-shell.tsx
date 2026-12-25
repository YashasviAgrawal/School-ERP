"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { CloudOff, RotateCw } from "lucide-react";
import { Button, Skeleton } from "@erp/ui";
import { AppShell, IdleSignOut, LogoMark, Wordmark } from "@erp/ui/shell";
import { CONSOLE_NAV } from "@/lib/nav";
import { useRequireSession } from "@/lib/session";
import { ROLE_LABEL } from "./bits";
import { ChooseOwnPassword } from "./password-form";

/** Platform staff can open every school, so the console signs them out sooner than a school's panel does. */
const CONSOLE_IDLE_MINUTES = 15;

/** The platform console's frame: the product's own mark, never a school's. */
export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const s = useRequireSession();
  const router = useRouter();

  if (s.state.status === "offline") return <Offline />;
  if (s.state.status !== "signed_in") return <ShellSkeleton />;
  const me = s.state.me;
  if (me.mustChangePassword) return <ChooseOwnPassword />;

  return (
    <>
      <IdleSignOut app="console" minutes={CONSOLE_IDLE_MINUTES} onIdle={() => s.signOut({ why: "idle" })} />
      <AppShell
        brand={<Wordmark title="School ERP" subtitle="Platform console" />}
        nav={CONSOLE_NAV}
        grants={[`role:${me.role}`]}
        user={{ name: me.name, email: me.email, roleLabel: ROLE_LABEL[me.role] }}
        profileHref="/account"
        onSignOut={async () => {
          await s.signOut();
          router.replace("/sign-in");
        }}
        searchPlaceholder="Search pages…"
        footer={
          <span className="flex items-center gap-1.5">
            <LogoMark className="size-4" /> School ERP · platform console
          </span>
        }
      >
        {children}
      </AppShell>
    </>
  );
}

function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-background" aria-busy="true" aria-label="Loading">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r bg-sidebar p-5 lg:block">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <div className="mt-8 space-y-2.5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-8" style={{ width: `${70 + ((i * 37) % 30)}%` }} />
          ))}
        </div>
      </aside>
      <div className="lg:pl-64">
        <div className="flex h-16 items-center justify-between border-b px-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="size-8 rounded-full" />
        </div>
        <div className="space-y-4 p-8">
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </div>
  );
}

function Offline() {
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border bg-card text-muted-foreground shadow-soft">
          <CloudOff className="size-6" />
        </div>
        <h1 className="text-lg font-semibold">Can&apos;t reach the server</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Check the internet connection. Your sign-in is safe; the console opens again once you&apos;re back online.
        </p>
        <Button className="mt-6" onClick={() => window.location.reload()}>
          <RotateCw /> Try again
        </Button>
      </div>
    </div>
  );
}
