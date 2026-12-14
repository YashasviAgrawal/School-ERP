import { getAdminContext } from "@/server/context/admin";
import { loadFeed } from "@/server/core/notifications/feed";
import { PageHeader } from "@/components/ui/display";
import { NotificationFeed } from "@/components/common/notification-feed";

export const metadata = { title: "Notifications" };

export default async function AdminNotifications() {
  const ctx = await getAdminContext();
  const items = await loadFeed(ctx.user.id, "admin", { schoolId: ctx.school.id });
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" description="Requests waiting on you, marks to verify and other alerts for your school." />
      <NotificationFeed surface="admin" items={items} />
    </div>
  );
}
