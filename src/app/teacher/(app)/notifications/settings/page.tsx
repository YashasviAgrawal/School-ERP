import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getTeacherContext } from "@/server/context/teacher";
import { getPreferences } from "@/server/core/notifications";
import { withUser } from "@/server/db/tenant";
import { phonePush } from "@/server/core/notifications/push";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationSettings } from "@/components/common/notification-settings";

export const metadata = { title: "Notification settings" };

export default async function TeacherNotificationSettings() {
  const ctx = await getTeacherContext();
  const [prefs, push] = await Promise.all([withUser(ctx.user.id, (tx) => getPreferences(tx, ctx.user.id)), phonePush(ctx.user.id, ctx.claims.did)]);
  return (
    <div>
      <Link href="/teacher/notifications" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {ctx.t.notifications.title}
      </Link>
      <MobilePageTitle title={ctx.t.notifications.settings} />
      <NotificationSettings surface="teacher" initial={prefs} push={push.key ? { key: push.key, endpoint: push.endpoint } : undefined} />
    </div>
  );
}
