import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getAdminContext } from "@/server/context/admin";
import { PageHeader } from "@/components/ui/display";
import { NoAccess } from "@/components/common/states";
import { ImportWizard } from "@/components/people/import-wizard";

export const metadata = { title: "Import staff" };

export default async function ImportStaffPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("staff.manage")) return <NoAccess what="add staff" back="/admin/staff" />;
  return (
    <div>
      <Link href="/admin/staff" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Staff
      </Link>
      <PageHeader title="Import staff from Excel" description="Add every teacher and office member at once. Each person signs in with their own mobile number." />
      <ImportWizard kind="staff" templateHref="/admin/staff/import/template" doneHref="/admin/staff" />
    </div>
  );
}
