import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { LangProvider } from "@/lib/i18n/client";
import { translator, type Lang } from "@/lib/i18n";
import { brandStyle } from "@/lib/utils";
import { Avatar } from "@/components/ui/misc";
import { LogoMark, SchoolMark } from "@/components/shell/logo";
import { BrandSheet } from "@/components/shell/brand-sheet";
import { PinOffer, UnlockForm } from "@/components/lock/pin-pad";
import { db } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { deviceLocked, LOCK_AFTER_SEC, refreshHolder, type PinSurface } from "@/server/core/identity/lock";
import { pinStatus } from "@/server/core/identity/pin";
import { getClient, getSchoolById } from "@/server/core/platform/schools";
import { photoSrc } from "@/server/core/files";
import { getClaims, readRefreshCookie } from "@/server/auth/web";
import { loginPath } from "@/server/auth/cookies";
import { firstName } from "@/lib/utils";

const safeNext = (next: string | undefined, surface: string) => (next && next.startsWith(`/${surface}`) && !next.startsWith("//") ? next : `/${surface}`);

/** The school whose colours and logo the app wears: the teacher's school, or a branded parent app's. */
async function brandFor(schoolId: string | null, clientId: string | null) {
  const id = schoolId ?? (clientId ? (await getClient(clientId))?.schoolId ?? null : null);
  return id ? await getSchoolById(id) : null;
}

function Shell({
  lang,
  school,
  appName,
  children,
}: {
  lang: Lang;
  school: { name: string; logoUrl: string | null; brandColor: string | null } | null;
  appName: string;
  children: React.ReactNode;
}) {
  return (
    <LangProvider lang={lang}>
      <div lang={lang} style={brandStyle(school?.brandColor)} className="bg-canvas min-h-dvh">
        <BrandSheet color={school?.brandColor} />
        <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col bg-background px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/0.15)]">
          <header className="flex items-center gap-2.5">
            {school ? <SchoolMark name={school.name} logoUrl={school.logoUrl} className="size-8 rounded-lg text-xs" /> : <LogoMark className="size-8" />}
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold">{school?.name ?? appName}</div>
              <div className="text-xs text-muted-foreground">{appName}</div>
            </div>
          </header>
          <main className="flex flex-1 flex-col justify-center py-6 animate-fade-in">{children}</main>
        </div>
      </div>
    </LangProvider>
  );
}

const appNameOf = (surface: PinSurface, lang: Lang) => (surface === "teacher" ? translator(lang).teacher.appName : "VPS Parent");

/** The lock screen: the person's name and photo, the PIN pad and "Forgot PIN?". */
export async function UnlockScreen({ surface, next }: { surface: PinSurface; next?: string }) {
  const held = await refreshHolder(await readRefreshCookie(surface), surface);
  if (!held) redirect(loginPath(surface));
  // nothing to unlock (the PIN was turned off, or the link is old): carry on
  if (!deviceLocked(held.device)) redirect(safeNext(next, surface));
  const [user] = await db.select({ name: users.name, photoUrl: users.photoUrl, lang: users.preferredLanguage }).from(users).where(eq(users.id, held.row.userId));
  const school = await brandFor(held.row.schoolId, held.row.clientId);
  const t = translator(user.lang);
  return (
    <Shell lang={user.lang} school={school} appName={appNameOf(surface, user.lang)}>
      <div className="flex flex-col items-center text-center" data-testid="lock-screen">
        <Avatar name={user.name} src={photoSrc(user.photoUrl)} size={64} />
        <p className="mt-3 text-sm text-muted-foreground">{t.lock.hello(firstName(user.name))}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{t.lock.unlockTitle}</h1>
        <p className="mt-1 text-xs text-muted-foreground">{t.lock.lockedHint(LOCK_AFTER_SEC / 60)}</p>
        <div className="mt-6">
          <UnlockForm surface={surface} next={safeNext(next, surface)} fingerprint={!!held.device.fingerprintId} />
        </div>
      </div>
    </Shell>
  );
}

/** After signing in on a phone with no PIN: set one, or "Not now". */
export async function PinOfferScreen({ surface, next }: { surface: PinSurface; next?: string }) {
  const claims = await getClaims(surface);
  if (!claims) redirect(loginPath(surface));
  const to = safeNext(next, surface);
  const status = await pinStatus(claims.sub, claims.did).catch(() => null);
  if (!status || status.set) redirect(to);
  const [user] = await db.select({ lang: users.preferredLanguage }).from(users).where(eq(users.id, claims.sub));
  const school = await brandFor(claims.sch ?? null, claims.cid);
  return (
    <Shell lang={user.lang} school={school} appName={appNameOf(surface, user.lang)}>
      <PinOffer surface={surface} next={to} />
    </Shell>
  );
}
