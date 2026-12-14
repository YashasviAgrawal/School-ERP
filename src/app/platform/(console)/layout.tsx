import { AdminShell } from "@/components/shell/admin-shell";
import { getPlatformContext } from "@/server/context/platform";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getPlatformContext();
  return (
    <AdminShell
      surface="platform"
      grants={[...ctx.role.permissions]}
      modules={[]}
      school={{ name: "VPS Platform", brandColor: "#4338ca", subtitle: "Platform console" }}
      user={{ name: ctx.user.name, email: ctx.user.email, roleLabel: ctx.role.name, photoUrl: ctx.user.photoUrl }}
    >
      {children}
    </AdminShell>
  );
}
