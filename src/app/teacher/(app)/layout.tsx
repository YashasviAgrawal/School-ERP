import { MobileShell, TeacherHeader } from "@/components/shell/mobile-shell";
import { getTeacherContext } from "@/server/context/teacher";
import { unreadCount } from "@/server/core/notifications";
import { AttendanceSync } from "@/components/attendance/attendance-sync";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getTeacherContext();
  const unread = await unreadCount(ctx.user.id, "teacher", ctx.school.id);
  return (
    <MobileShell
      app="teacher"
      brandColor={ctx.school.brandColor}
      header={
        <TeacherHeader
          school={{ id: ctx.school.id, name: ctx.school.name, logoUrl: ctx.school.logoUrl }}
          schools={ctx.memberships.map((m) => ({ schoolId: m.schoolId, schoolName: m.schoolName, logoUrl: m.logoUrl }))}
          user={{ name: ctx.user.name, photoUrl: ctx.user.photoUrl }}
          unread={unread}
        />
      }
    >
      {children}
      {ctx.perms.moduleEnabled("attendance") && <AttendanceSync />}
    </MobileShell>
  );
}
