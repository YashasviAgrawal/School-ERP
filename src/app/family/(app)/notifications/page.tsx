import { getParentContext } from "@/server/context/family";
import { loadFeed } from "@/server/core/notifications/feed";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationFeed } from "@/components/common/notification-feed";

export const metadata = { title: "Notifications" };

export default async function FamilyNotifications() {
  const ctx = await getParentContext();
  const names = new Map(ctx.children.map((c) => [c.id, c.firstName]));
  // One inbox for every child; each alert is tagged with the child it is about.
  const items = await loadFeed(ctx.user.id, "family", { childNames: names });
  return (
    <div>
      <MobilePageTitle
        title={ctx.t.notifications.title}
        subtitle={ctx.children.length > 1 ? ctx.t.notifications.allChildren : undefined}
        action={
          <Link href="/family/notifications/settings" aria-label={ctx.t.notifications.settings} className="flex size-10 items-center justify-center rounded-full border bg-card shadow-soft transition active:scale-95">
            <Settings2 className="size-[18px]" />
          </Link>
        }
      />
      <NotificationFeed surface="family" items={items} compact />
    </div>
  );
}
