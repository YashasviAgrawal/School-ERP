import { firstName } from "@/lib/utils";
import { ChildBar, MobileShell } from "@/components/shell/mobile-shell";
import { SchoolMark, LogoMark } from "@/components/shell/logo";
import { getFamilyContext } from "@/server/context/family";
import { unreadCount } from "@/server/core/notifications";
import { tourSeen } from "@/server/core/onboarding/tour";
import { FirstLaunchTour } from "@/components/onboarding/tour";
import { LockWatcher } from "@/components/lock/pin-pad";
import { appLockOn } from "@/server/core/identity/pin";
import { LOCK_AFTER_SEC } from "@/server/core/identity/lock";
import { YearBanner } from "@/components/family/years";
import { OfflineSupport } from "@/components/pwa/offline-support";
import type { Metadata } from "next";
import { familyAppMetadata } from "@/server/pwa/metadata";

/** A school's own app installs as that school's app (its name, icon and colour). */
export async function generateMetadata(): Promise<Metadata> {
  const ctx = await getFamilyContext();
  return familyAppMetadata(ctx.branded?.code ?? null);
}

export default async function FamilyLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getFamilyContext();
  const [unread, lockOn] = await Promise.all([unreadCount(ctx.user.id, "family", ctx.branded?.id), appLockOn(ctx.user.id, ctx.claims.did)]);
  const brand = ctx.branded ?? (ctx.isCommonApp ? null : ctx.child.school);
  return (
    <MobileShell
      app="family"
      lang={ctx.t.lang}
      brandColor={brand?.brandColor ?? ctx.child.school.brandColor}
      header={
        <ChildBar
          items={ctx.children}
          selectedId={ctx.child.id}
          groupBySchool={ctx.isCommonApp && new Set(ctx.children.map((c) => c.schoolId)).size > 1}
          unread={unread}
          title={
            <div className="flex items-center gap-2.5">
              {brand ? <SchoolMark name={brand.name} logoUrl={brand.logoUrl} className="size-8 rounded-lg text-xs" /> : <LogoMark className="size-8" />}
              <div className="min-w-0 leading-tight">
                <div className="truncate text-sm font-semibold">{brand ? brand.name : "VPS Parent"}</div>
                <div className="text-xs text-muted-foreground">{ctx.t.lang === "hi" ? `नमस्ते, ${firstName(ctx.user.name)}` : `Hello, ${firstName(ctx.user.name)}`}</div>
              </div>
            </div>
          }
        />
      }
    >
      {ctx.child.pastYear && ctx.child.year && <YearBanner studentId={ctx.child.id} name={ctx.child.year.name} classLabel={ctx.child.classLabel} />}
      {children}
      {lockOn && <LockWatcher minutes={LOCK_AFTER_SEC / 60} />}
      <OfflineSupport app="family" lock={{ on: lockOn, afterSec: LOCK_AFTER_SEC }} warm={["/family", "/family/diary", "/family/attendance"]} />
      {!tourSeen(ctx.user, "family") && <FirstLaunchTour app="family" kids={ctx.children.map((c) => ({ id: c.id, firstName: c.firstName, photoUrl: c.photoUrl }))} />}
    </MobileShell>
  );
}
