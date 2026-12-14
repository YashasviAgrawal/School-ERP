import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { and, count, eq, inArray } from "drizzle-orm";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listTypes, OPEN } from "@/server/modules/requests/service";
import { requests } from "@/server/modules/requests/schema";
import { getSetting } from "@/server/core/settings";
import { PageHeader } from "@/components/ui/display";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { TypesEditor } from "@/components/requests/types-editor";

export const metadata = { title: "Request types" };

export default async function RequestTypesPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("requests")) return <ModuleOff name="Parent requests" />;
  if (!ctx.perms.has("requests.configure")) return <NoAccess what="request types" back="/admin/requests" />;
  const { types, open, hours } = await withAdmin(async (tx) => {
    const [types, open, hours] = await Promise.all([
      listTypes(tx, ctx.school.id),
      tx.select({ typeId: requests.typeId, n: count() }).from(requests).where(and(eq(requests.schoolId, ctx.school.id), inArray(requests.status, OPEN))).groupBy(requests.typeId),
      getSetting(tx, ctx.school.id, "requests.reminderAfterHours"),
    ]);
    return { types, open: new Map(open.map((o) => [o.typeId, o.n])), hours };
  });

  return (
    <div className="max-w-4xl">
      <Link href="/admin/requests" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="size-4" /> Parent requests
      </Link>
      <PageHeader
        title="Request types"
        description={`What parents can ask for in the app, and who handles it. A class with no class teacher sends its requests to the office. If nobody acts for ${hours} hours, the handler gets a reminder.`}
      />
      <TypesEditor types={types.map((t) => ({ id: t.id, kind: t.kind, name: t.name, description: t.description, route: t.route, active: t.active, open: open.get(t.id) ?? 0 }))} />
    </div>
  );
}
