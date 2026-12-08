import { Briefcase, Mail, Phone, ShieldCheck } from "lucide-react";
import { getAdminContext } from "@/server/context/admin";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";

export const metadata = { title: "My profile" };

export default async function AdminProfile() {
  const ctx = await getAdminContext();
  const rows = [
    { icon: Phone, label: "Mobile", value: ctx.user.mobile ? `+91 ${ctx.user.mobile}` : "—" },
    { icon: Mail, label: "Email", value: ctx.user.email ?? "—" },
    { icon: Briefcase, label: "Designation", value: [ctx.staff?.designation, ctx.staff?.employeeNo].filter(Boolean).join(" · ") || "—" },
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My profile" description="Your details at this school. Ask the principal to change your roles." />
      <Card className="p-6">
        <div className="flex items-center gap-4">
          <Avatar name={ctx.user.name} src={ctx.user.photoUrl} size={64} />
          <div>
            <div className="text-xl font-semibold tracking-tight">{ctx.user.name}</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {ctx.roles.map((r) => (
                <Badge key={r.id} tone="primary">
                  <ShieldCheck className="size-3" /> {r.name}
                </Badge>
              ))}
            </div>
          </div>
        </div>
        <dl className="mt-6 grid gap-4 sm:grid-cols-3">
          {rows.map((r) => (
            <div key={r.label} className="rounded-xl bg-muted/50 p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <r.icon className="size-3.5" /> {r.label}
              </dt>
              <dd className="mt-1 truncate text-sm font-medium">{r.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
