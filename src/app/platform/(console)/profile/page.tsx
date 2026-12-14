import { Mail, Phone, ShieldCheck } from "lucide-react";
import { getPlatformContext } from "@/server/context/platform";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "My profile" };

export default async function PlatformProfile() {
  const ctx = await getPlatformContext();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My profile" description="Your VPS team account." />
      <Card className="p-6">
        <div className="flex items-center gap-4">
          <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={64} />
          <div>
            <div className="text-xl font-semibold tracking-tight">{ctx.user.name}</div>
            <Badge tone="primary" className="mt-1">
              <ShieldCheck /> {ctx.role.name}
            </Badge>
          </div>
        </div>
        <dl className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-muted/50 p-3.5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Mail className="size-3.5" /> Email</dt>
            <dd className="mt-1 truncate text-sm font-medium">{ctx.user.email ?? "—"}</dd>
          </div>
          <div className="rounded-xl bg-muted/50 p-3.5">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Phone className="size-3.5" /> Mobile</dt>
            <dd className="mt-1 truncate text-sm font-medium">{ctx.user.mobile ? `+91 ${ctx.user.mobile}` : "—"}</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
