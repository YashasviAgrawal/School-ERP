import { getTeacherContext } from "@/server/context/teacher";
import { loadFeed } from "@/server/core/notifications/feed";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationFeed } from "@/components/common/notification-feed";

export const metadata = { title: "Notifications" };

export default async function TeacherNotifications() {
  const ctx = await getTeacherContext();
  const items = await loadFeed(ctx.user.id, "teacher", { schoolId: ctx.school.id });
  return (
    <div>
      <MobilePageTitle
        title="Notifications"
        subtitle={ctx.school.name}
        action={
          <Link href="/teacher/notifications/settings" aria-label="Notification settings" className="flex size-10 items-center justify-center rounded-full border bg-card shadow-soft transition active:scale-95">
            <Settings2 className="size-[18px]" />
          </Link>
        }
      />
      <NotificationFeed surface="teacher" items={items} compact />
    </div>
  );
}
