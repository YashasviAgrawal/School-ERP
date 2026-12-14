import type { Metadata } from "next";
import { SchoolMark, LogoMark } from "@/components/shell/logo";
import { PrivacyNoticeView } from "@/components/privacy/privacy-notice";
import { brandStyle } from "@/lib/utils";
import { redirect } from "next/navigation";
import { loadFamilyContext } from "@/server/context/family";
import { noticeFor, noticeStatus } from "@/server/core/privacy/service";

export const metadata: Metadata = { title: "Privacy notice" };

/**
 * The privacy notice (doc: DPDP, "a privacy notice on a parent's first login").
 * Every family screen sends a parent here until they read the current version;
 * after that it stays under More as a read-only page.
 */
export default async function PrivacyPage() {
  const ctx = await loadFamilyContext();
  // the parent who set up a student's login has read it
  if (ctx.student) redirect("/family");
  const stu = ctx.claims.stu ?? [];
  const [en, hi, status] = await Promise.all([noticeFor(ctx.user.id, stu, "en"), noticeFor(ctx.user.id, stu, "hi"), noticeStatus(ctx.user.id)]);
  const brand = ctx.branded ?? (ctx.isCommonApp ? null : ctx.child.school);
  const schools = [...new Map(ctx.children.map((c) => [c.school.id, c.school])).values()];

  return (
    <div style={brandStyle(brand?.brandColor ?? ctx.child.school.brandColor)} className="bg-canvas min-h-dvh">
      <div className="relative mx-auto min-h-dvh max-w-[480px] bg-background px-5 pt-[max(1rem,env(safe-area-inset-top))] shadow-[0_0_0_1px_var(--border),0_30px_80px_-20px_rgb(0_0_0/0.15)]">
        <header className="flex items-center gap-2.5 border-b pb-3">
          {brand ? <SchoolMark name={brand.name} logoUrl={brand.logoUrl} className="size-8 rounded-lg text-xs" /> : <LogoMark className="size-8" />}
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-semibold">{brand ? brand.name : "VPS Parent"}</div>
            <div className="truncate text-xs text-muted-foreground">{schools.length > 1 ? schools.map((s) => s.shortName ?? s.name).join(" · ") : ctx.user.name}</div>
          </div>
        </header>
        <main className="pb-8 animate-fade-in">
          <PrivacyNoticeView
            notices={{ en, hi }}
            initialLanguage={ctx.user.preferredLanguage}
            mode={status.acknowledged ? "read" : "accept"}
            acknowledgedAt={status.acknowledgedAt?.toISOString() ?? null}
          />
        </main>
      </div>
    </div>
  );
}
