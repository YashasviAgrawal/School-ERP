import { getTeacherContext } from "@/server/context/teacher";
import { loadFeed } from "@/server/core/notifications/feed";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationFeed } from "@/components/common/notification-feed";

export const metadata = { title: "Notifications" };

export default async function TeacherNotifications() {
  const ctx = await getTeacherContext();
  const items = await loadFeed(ctx.user.id, "teacher", { schoolId: ctx.school.id });
  return (
    <div>
      <MobilePageTitle title="Notifications" subtitle={ctx.school.name} />
      <NotificationFeed surface="teacher" items={items} compact />
    </div>
  );
}
