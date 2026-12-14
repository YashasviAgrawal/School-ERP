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
  const t = ctx.t;
  const N = t.teacher.nt;
  if (!ctx.perms.moduleEnabled("announcements"))
    return (
      <div>
        <MobilePageTitle title={t.notices.title} />
        <EmptyState icon={Megaphone} title={t.common.notUsed} description={N.notKept(ctx.school.name)} />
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
      <MobilePageTitle help={{ app: "teacher", topic: "announcements" }}
        title={t.notices.title}
        subtitle={sends ? N.subtitleSends : N.subtitle}
        action={
          sends ? (
            <Button asChild size="sm">
              <Link href="/teacher/announcements/new">
                <Plus /> {t.teacher.dy.new}
              </Link>
            </Button>
          ) : undefined
        }
      />
      {sends && (
        <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
          {[
            { key: "school", label: N.fromSchool, href: "/teacher/announcements", n: unread },
            { key: "sent", label: N.sentByMe, href: "/teacher/announcements?tab=sent", n: 0 },
          ].map((x) => (
            <Link key={x.key} href={x.href} className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition", tab === x.key ? "bg-card shadow-soft" : "text-muted-foreground")}>
              {x.label}
              {x.n > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{x.n}</span>}
            </Link>
          ))}
        </nav>
      )}

      {tab === "school" ? (
        received.length ? (
          <div className="space-y-2.5">
            {received.map((n) => (
              <NoticeRow key={n.id} n={n} href={`/teacher/announcements/${n.id}`} timeZone={tz} t={t} />
            ))}
          </div>
        ) : (
          <EmptyState icon={Megaphone} title={N.noNotices} description={N.noNoticesHint} />
        )
      ) : sent.length ? (
        <SentList rows={sent} hrefFor={(id) => `/teacher/announcements/${id}`} timeZone={tz} compact t={t} />
      ) : (
        <EmptyState
          icon={Megaphone}
          title={N.noneSent}
          description={N.noneSentHint}
          action={
            <Button asChild>
              <Link href="/teacher/announcements/new">
                <Plus /> {N.newNotice}
              </Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
