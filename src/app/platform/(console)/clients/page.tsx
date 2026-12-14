import { eq } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { appClients, schools } from "@/server/core/platform/schema";
import { PageHeader, Table, TBody, TD, TH, THead, TR } from "@/components/ui/display";
import { Badge } from "@/components/ui/badge";
import { NoAccess } from "@/components/common/states";
import { ClientEditButton } from "@/components/platform/console-forms";

export const metadata = { title: "App clients" };

const TYPE = { platform: "Platform", admin: "Admin panel", teacher: "Teacher app", family: "Parent app" } as const;

export default async function ClientsPage() {
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.clients.manage")) return <NoAccess what="app clients" back="/platform" />;
  const rows = await withSystem(
    (tx) => tx.select({ c: appClients, school: schools.name }).from(appClients).leftJoin(schools, eq(schools.id, appClients.schoolId)).orderBy(appClients.type, appClients.id),
    ctx.user.id,
  );
  return (
    <div>
      <PageHeader
        title="App clients"
        description="Every app build has a client ID. A client tied to one school can only ever receive tokens for that school; common apps serve all schools."
      />
      <div className="overflow-hidden rounded-2xl border bg-card shadow-soft">
        <Table>
          <THead>
            <TR>
              <TH>Client</TH>
              <TH>Type</TH>
              <TH>Schools</TH>
              <TH>Min / latest</TH>
              <TH>Status</TH>
              <TH className="w-px" />
            </TR>
          </THead>
          <TBody>
            {rows.map(({ c, school }) => (
              <TR key={c.id}>
                <TD>
                  <p className="font-medium">{c.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{c.id}</p>
                </TD>
                <TD>{TYPE[c.type]}</TD>
                <TD>{school ?? <span className="text-muted-foreground">All schools</span>}</TD>
                <TD className="font-mono text-xs">
                  {c.minSupportedVersion} / {c.latestVersion}
                </TD>
                <TD>{c.active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Disabled</Badge>}</TD>
                <TD>
                  <ClientEditButton client={{ id: c.id, name: c.name, minSupportedVersion: c.minSupportedVersion, latestVersion: c.latestVersion, storeUrl: c.storeUrl, active: c.active }} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
    </div>
  );
}
