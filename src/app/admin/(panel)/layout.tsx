import { Eye } from "lucide-react";
import { AdminShell } from "@/components/shell/admin-shell";
import { ApiRetiringBanner } from "@/components/shell/api-retiring-banner";
import { getAdminContext } from "@/server/context/admin";
import { unreadCount } from "@/server/core/notifications";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getAdminContext();
  const unread = await unreadCount(ctx.user.id, "admin", ctx.school.id);
  const viewingPast = ctx.session && ctx.currentSession && ctx.session.id !== ctx.currentSession.id;
  return (
    <AdminShell
      surface="admin"
      grants={[...ctx.perms.grants.keys()]}
      modules={[...ctx.perms.enabledModules]}
      school={{ name: ctx.school.name, logoUrl: ctx.school.logoUrl, brandColor: ctx.school.brandColor, subtitle: `${ctx.school.board} · ${ctx.school.city ?? ctx.school.code}` }}
      user={{ name: ctx.user.name, email: ctx.user.email, roleLabel: ctx.roles.map((r) => r.name).join(", ") || "Staff", photoUrl: ctx.user.photoUrl }}
      sessions={ctx.sessions.map((s) => ({ id: s.id, name: s.name, status: s.status }))}
      sessionId={ctx.session?.id}
      unread={unread}
      banner={
        <>
          {viewingPast ? (
            <div className="flex items-center justify-center gap-2 border-b bg-info-soft px-4 py-2 text-sm text-info">
              <Eye className="size-4" /> You are viewing {ctx.session!.name}.{" "}
              {ctx.readOnly ? "This session is read-only." : "Changes to a closed session are audited."}
            </div>
          ) : null}
          <ApiRetiringBanner />
        </>
      }
    >
      {children}
    </AdminShell>
  );
}
