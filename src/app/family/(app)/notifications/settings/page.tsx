import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getFamilyContext } from "@/server/context/family";
import { getPreferences } from "@/server/core/notifications";
import { withUser } from "@/server/db/tenant";
import { MobilePageTitle } from "@/components/mobile/bits";
import { NotificationSettings } from "@/components/common/notification-settings";

export const metadata = { title: "Notification settings" };

export default async function FamilyNotificationSettings() {
  const ctx = await getFamilyContext();
  const prefs = await withUser(ctx.user.id, (tx) => getPreferences(tx, ctx.user.id));
  return (
    <div>
      <Link href="/family/notifications" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {ctx.t.notifications.title}
      </Link>
      <MobilePageTitle title={ctx.t.notifications.settings} />
      <NotificationSettings surface="family" initial={prefs} />
    </div>
  );
}
