import Link from "next/link";
import { Megaphone, Plus } from "lucide-react";
import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { canAnnounce, inbox, sentList } from "@/server/modules/announcements/service";
import { MobilePageTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { NoticeRow } from "@/components/announcements/notice-card";
import { SentList } from "@/components/announcements/sent-list";
import { cn } from "@/lib/utils";

export const metadata = { title: "Notices" };

export default async function TeacherNotices({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  if (!ctx.perms.moduleEnabled("announcements"))
    return (
      <div>
        <MobilePageTitle title="Notices" />
        <EmptyState icon={Megaphone} title="Not used by the school" description={`${ctx.school.name} doesn't send notices through the app.`} />
      </div>
    );
  const sends = canAnnounce(ctx.perms);
  const tab = sp.tab === "sent" && sends ? "sent" : "school";
  const tz = ctx.school.timeZone;
  const { received, sent } = await withTeacher(async (tx) => ({
    received: await inbox(tx, ctx.school.id, { userId: ctx.user.id, role: "staff" }, { limit: 50 }),
    sent: sends ? await sentList(tx, ctx.school.id, { userId: ctx.user.id, perms: ctx.perms }, { mine: true }, 50) : [],
  }));
  const unread = received.filter((n) => !n.read).length;

  return (
    <div className="space-y-4">
      <MobilePageTitle
        title="Notices"
        subtitle={sends ? "From the school, and the ones you send to parents" : "From the school"}
        action={
          sends ? (
            <Button asChild size="sm">
              <Link href="/teacher/announcements/new">
                <Plus /> New
              </Link>
            </Button>
          ) : undefined
        }
      />
      {sends && (
        <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
          {[
            { key: "school", label: "From school", href: "/teacher/announcements", n: unread },
            { key: "sent", label: "Sent by me", href: "/teacher/announcements?tab=sent", n: 0 },
          ].map((t) => (
            <Link key={t.key} href={t.href} className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition", tab === t.key ? "bg-card shadow-soft" : "text-muted-foreground")}>
              {t.label}
              {t.n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{t.n}</span>}
            </Link>
          ))}
        </nav>
      )}

      {tab === "school" ? (
        received.length ? (
          <div className="space-y-2.5">
            {received.map((n) => (
              <NoticeRow key={n.id} n={n} href={`/teacher/announcements/${n.id}`} timeZone={tz} />
            ))}
          </div>
        ) : (
          <EmptyState icon={Megaphone} title="No notices yet" description="Notices the office sends to staff show up here." />
        )
      ) : sent.length ? (
        <SentList rows={sent} hrefFor={(id) => `/teacher/announcements/${id}`} timeZone={tz} compact />
      ) : (
        <EmptyState
          icon={Megaphone}
          title="You haven't sent a notice yet"
          description="Tell the parents of your class about a test, a trip or anything they need to know."
          action={
            <Button asChild>
              <Link href="/teacher/announcements/new">
                <Plus /> New notice
              </Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
