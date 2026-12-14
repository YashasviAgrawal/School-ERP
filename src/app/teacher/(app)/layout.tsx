import { MobileShell, TeacherHeader } from "@/components/shell/mobile-shell";
import { getTeacherContext } from "@/server/context/teacher";
import { unreadCount } from "@/server/core/notifications";
import { withTenant } from "@/server/db/tenant";
import { openCount } from "@/server/modules/requests/service";
import { AttendanceSync } from "@/components/attendance/attendance-sync";
import { tourSeen } from "@/server/core/onboarding/tour";
import { FirstLaunchTour } from "@/components/onboarding/tour";
import { LockWatcher } from "@/components/lock/pin-pad";
import { appLockOn } from "@/server/core/identity/pin";
import { LOCK_AFTER_SEC } from "@/server/core/identity/lock";
import { OfflineSupport } from "@/components/pwa/offline-support";
import { PushSync } from "@/components/pwa/push-ui";
import { phonePush } from "@/server/core/notifications/push";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getTeacherContext();
  const [unread, waiting, lockOn, push] = await Promise.all([
    unreadCount(ctx.user.id, "teacher", ctx.school.id),
    ctx.perms.moduleEnabled("requests") ? withTenant({ schoolId: ctx.school.id, userId: ctx.user.id }, (tx) => openCount(tx, ctx.school.id, ctx.perms)) : 0,
    appLockOn(ctx.user.id, ctx.claims.did),
    phonePush(ctx.user.id, ctx.claims.did),
  ]);
  return (
    <MobileShell
      app="teacher"
      lang={ctx.t.lang}
      brandColor={ctx.school.brandColor}
      badges={{ "/teacher/requests": waiting }}
      header={
        <TeacherHeader
          school={{ id: ctx.school.id, name: ctx.school.name, logoUrl: ctx.school.logoUrl }}
          schools={ctx.memberships.map((m) => ({ schoolId: m.schoolId, schoolName: m.schoolName, logoUrl: m.logoUrl }))}
          user={{ name: ctx.user.name, photoUrl: ctx.user.photoUrl }}
          unread={unread}
        />
      }
    >
      {/* alerts on this phone (doc: "Delivered as a push notification"): offered on home, kept in step */}
      {push.key && <PushSync app="teacher" pushKey={push.key} endpoint={push.endpoint} />}
      {children}
      {ctx.perms.moduleEnabled("attendance") && <AttendanceSync />}
      {lockOn && <LockWatcher minutes={LOCK_AFTER_SEC / 60} />}
      {/* the doc: attendance and marks entry work offline, so a class teacher's registers for today are kept fresh on the phone */}
      <OfflineSupport
        app="teacher"
        lock={{ on: lockOn, afterSec: LOCK_AFTER_SEC }}
        warm={["/teacher", ...(ctx.perms.moduleEnabled("attendance") ? ["/teacher/attendance", ...[...ctx.perms.assignments.classTeacherOf].map((id) => `/teacher/attendance/${id}`)] : [])]}
      />
      {!tourSeen(ctx.user, "teacher") && <FirstLaunchTour app="teacher" />}
    </MobileShell>
  );
}
