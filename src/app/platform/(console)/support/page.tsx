import Link from "next/link";
import { ArrowRight, LifeBuoy, ShieldCheck } from "lucide-react";
import { withSystem } from "@/server/db/tenant";
import { getPlatformContext } from "@/server/context/platform";
import { myGrants } from "@/server/core/platform/console";
import { schools } from "@/server/core/platform/schema";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NoAccess } from "@/components/common/states";
import { OpenSupportForm } from "@/components/platform/console-forms";
import { fmtRelative, fmtTime } from "@/lib/dates";

export const metadata = { title: "Support access" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ school?: string }> }) {
  const { school } = await searchParams;
  const ctx = await getPlatformContext();
  if (!ctx.can("platform.support_access")) return <NoAccess what="support access" back="/platform" />;
  const { list, grants } = await withSystem(
    async (tx) => {
      const now = new Date();
      return {
        list: await tx.select({ id: schools.id, name: schools.name, code: schools.code }).from(schools).orderBy(schools.name),
        grants: (await myGrants(tx, ctx.user.id)).map((g) => ({ ...g, live: !g.grant.revokedAt && g.grant.expiresAt > now })),
      };
    },
    ctx.user.id,
  );
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Support access" description="Open a school's data read-only, with a reason, for a limited time. The school sees every access in its audit log." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="p-6">
          <OpenSupportForm schools={list} defaultSchoolId={school} />
        </Card>
        <div className="space-y-4">
          <div className="flex gap-3 rounded-2xl border border-info/20 bg-info-soft/50 p-4 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-info" />
            <p className="text-muted-foreground">
              Support access is <span className="font-medium text-foreground">read-only</span>. Parent phone numbers stay hidden. It ends by itself when the time runs out.
            </p>
          </div>
          <Card className="overflow-hidden">
            <h2 className="border-b px-4 py-3 text-sm font-semibold">Your recent sessions</h2>
            {grants.length ? (
              <ul className="divide-y">
                {grants.map(({ grant, schoolName, live }) => {
                  return (
                    <li key={grant.id}>
                      <Link href={`/platform/support/${grant.id}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-muted/50">
                        <LifeBuoy className="size-4 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{schoolName}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {fmtRelative(grant.createdAt)} · {grant.reason}
                          </p>
                        </div>
                        {live ? <Badge tone="success">Until {fmtTime(grant.expiresAt)}</Badge> : <Badge>Ended</Badge>}
                        <ArrowRight className="size-4 text-muted-foreground" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-4 py-5 text-sm text-muted-foreground">No sessions yet.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
