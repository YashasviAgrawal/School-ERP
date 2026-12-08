import { getFamilyContext } from "@/server/context/family";
import { loadFeed } from "@/server/core/notifications/feed";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationFeed } from "@/components/common/notification-feed";

export const metadata = { title: "Notifications" };

export default async function FamilyNotifications() {
  const ctx = await getFamilyContext();
  const names = new Map(ctx.children.map((c) => [c.id, c.firstName]));
  // One inbox for every child; each alert is tagged with the child it is about.
  const items = await loadFeed(ctx.user.id, "family", { childNames: names });
  return (
    <div>
      <MobilePageTitle title="Notifications" subtitle={ctx.children.length > 1 ? "For all your children" : undefined} />
      <NotificationFeed surface="family" items={items} compact />
    </div>
  );
}
