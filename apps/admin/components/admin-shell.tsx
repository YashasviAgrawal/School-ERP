"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check, CloudOff, RotateCw } from "lucide-react";
import type { MembershipOption, SignInResult } from "@erp/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger, Skeleton, toast } from "@erp/ui";
import { AppShell, IdleSignOut, LogoMark, SchoolMark } from "@erp/ui/shell";
import { api, errorMessage } from "@/lib/api";
import { useRequireSession, useSession } from "@/lib/session";
import { ADMIN_AREAS } from "@/lib/nav";
import { recordSearch } from "@/lib/search";
import { RoleBadge } from "./bits";
import { ChooseOwnPassword } from "./account/choose-password";
import { RetiringBanner } from "./retiring-banner";

/**
 * The admin panel's frame. The school (name, logo, brand colour), the person
 * and what their role lets them open all come from the session; people who
 * aren't signed in are sent to the sign-in page and back.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const s = useRequireSession();
  const router = useRouter();
  const signedIn = s.state.status === "signed_in" ? s.state.me : null;
  // names, admission numbers and mobiles, from the lists this person's role opens
  const searchRecords = React.useMemo(() => (signedIn ? recordSearch(signedIn) : undefined), [signedIn]);

  if (s.state.status === "offline") return <Offline />;
  if (s.state.status !== "signed_in") return <ShellSkeleton />;
  const me = s.state.me;
  if (me.user.mustChangePassword) return <ChooseOwnPassword />;

  return (
    <>
      {/* the school chooses how long (Team access); the sign-in page then says why */}
      <IdleSignOut app="admin" minutes={me.idleMinutes} onIdle={() => s.signOut({ why: "idle" })} />
      <AppShell
        brand={
          <div className="flex items-center gap-3">
            <SchoolMark name={me.school.name} logoUrl={me.school.logoUrl} color={me.school.color} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold" title={me.school.name}>
                {me.school.name}
              </div>
              <div className="truncate text-xs text-muted-foreground">Admin panel</div>
            </div>
          </div>
        }
        areas={ADMIN_AREAS}
        grants={Object.keys(me.permissions)}
        modules={me.modules}
        user={{ name: me.user.name, email: me.user.email ?? me.user.phone, roleLabel: me.role.name }}
        actions={me.otherMemberships > 0 ? <SchoolSwitcher /> : undefined}
        banner={<RetiringBanner />}
        profileHref="/account"
        onSignOut={async () => {
          await s.signOut();
          router.replace("/sign-in");
        }}
        searchPlaceholder={searchRecords ? "Search pages, names, admission no. or mobile…" : "Search pages…"}
        searchRecords={searchRecords}
        footer={
          <span className="flex items-center gap-1.5">
            <LogoMark className="size-4" /> School ERP · {me.school.code}
          </span>
        }
      >
        {children}
      </AppShell>
    </>
  );
}

/** For people who work at more than one school: move between them without signing in again. */
function SchoolSwitcher() {
  const session = useSession();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<MembershipOption[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    api
      .get<MembershipOption[]>("/auth/memberships", { query: { surface: "admin" } })
      .then(setOptions)
      .catch((e) => toast.error(errorMessage(e)));
  }, [open]);

  const go = async (o: MembershipOption) => {
    if (o.current) return setOpen(false);
    setBusy(o.membershipId);
    try {
      const r = await api.post<SignInResult>("/auth/switch", { membershipId: o.membershipId, surface: "admin", client: "web" });
      if (r.status !== "signed_in") throw new Error("unexpected");
      session.signedIn(r);
      setOpen(false);
      router.replace("/");
      toast.success(`Now in ${o.school.name}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-1.5">
          <ArrowLeftRight /> <span className="hidden sm:inline">Switch school</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-2">
        <div className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Your schools</div>
        {!options ? (
          <div className="space-y-2 p-1">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : (
          <ul className="space-y-1">
            {options.map((o) => (
              <li key={o.membershipId}>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void go(o)}
                  className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition hover:bg-muted disabled:opacity-60"
                >
                  <SchoolMark name={o.school.name} logoUrl={o.school.logoUrl} className="size-9" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{o.school.name}</div>
                    <RoleBadge name={o.role.name} color={o.role.color} className="mt-0.5" />
                  </div>
                  {o.current ? <Check className="size-4 text-primary-ink" /> : busy === o.membershipId ? <RotateCw className="size-4 animate-spin text-muted-foreground" /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ShellSkeleton() {
  return (
    <div className="min-h-dvh bg-background" aria-busy="true" aria-label="Loading">
      <aside className="fixed inset-y-3 left-3 hidden w-[17.5rem] rounded-3xl border border-border/70 bg-sidebar p-5 shadow-soft lg:block">
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
        <div className="mt-7 space-y-2">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="flex h-[52px] items-center gap-3 px-0.5">
              <Skeleton className="size-9 rounded-xl" />
              <Skeleton className="h-3.5" style={{ width: `${40 + ((i * 37) % 35)}%` }} />
            </div>
          ))}
        </div>
      </aside>
      <div className="lg:pl-[19.25rem]">
        <div className="flex h-16 items-center justify-between px-6 lg:px-8">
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
        <h1 className="text-lg font-semibold">Can&apos;t reach the school&apos;s server</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Check the internet connection. Your sign-in is safe; the panel opens again once you&apos;re back online.</p>
        <Button className="mt-6" onClick={() => window.location.reload()}>
          <RotateCw /> Try again
        </Button>
      </div>
    </div>
  );
}
