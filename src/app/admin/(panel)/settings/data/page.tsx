import { CalendarClock, FileArchive, FileSpreadsheet, Images, KeyRound, Mail, PauseCircle, ShieldCheck, Trash2 } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { listExports, EXPORT_DAYS } from "@/server/core/data/export";
import { DELETION_GRACE_DAYS } from "@/server/core/data/deletion";
import { PageHeader } from "@/components/ui/display";
import { Card } from "@/components/ui/card";
import { NoAccess } from "@/components/common/states";
import { ExportList } from "@/components/data/export-list";
import { exportItems } from "@/components/data/export-items";
import { RequestExportButton } from "@/components/data/request-export";

export const metadata = { title: "School data" };

const INCLUDED = [
  { icon: FileSpreadsheet, title: "Every record", text: "Students, guardians, staff, classes, attendance, timetable, diary, marks and results, notices, requests and the audit log. One CSV file per table; each opens in Excel." },
  { icon: Images, title: "Every file", text: "Photos, documents, diary attachments and notice files, as they were uploaded." },
  { icon: KeyRound, title: "Never included", text: "Passwords, PINs and sign-in codes. Nobody can use the export to sign in." },
];

const STEPS = [
  { icon: Mail, text: "The principal writes to VPS from the school's registered email, or on the school's letterhead." },
  { icon: PauseCircle, text: "VPS pauses the school's apps and makes a final export for you to keep." },
  { icon: CalendarClock, text: `${DELETION_GRACE_DAYS} days later everything is deleted: records, files, and the logins of people who belong to no other school. Until then it can be called off.` },
  { icon: ShieldCheck, text: "VPS confirms in writing. Backups that still hold the data are overwritten within 35 days." },
];

export default async function SchoolDataPage() {
  const ctx = await getAdminContext();
  if (!ctx.perms.has("data.export")) return <NoAccess what="the school's data exports" />;
  const rows = await withAdmin((tx) => listExports(tx, ctx.school.id));
  const items = exportItems(rows);
  const busy = items.some((i) => i.status === "pending" || i.status === "running");
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Settings"
        title="School data"
        description="Your school's records belong to your school. Download a full copy whenever you need one, for your own files or to move to another system."
      />

      <Card className="overflow-hidden">
        <header className="flex flex-col gap-3 border-b px-6 py-5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 font-semibold">
              <FileArchive className="size-4 text-primary" /> Full export
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">One ZIP file with everything. It can be downloaded for {EXPORT_DAYS} days, and each export and download is in the audit log.</p>
          </div>
          <RequestExportButton busy={busy} />
        </header>
        <div className="grid gap-4 border-b bg-muted/30 px-6 py-5 sm:grid-cols-3">
          {INCLUDED.map((x) => (
            <div key={x.title} className="flex gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-primary shadow-soft">
                <x.icon className="size-4" />
              </span>
              <div>
                <p className="text-sm font-medium">{x.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{x.text}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="px-6 py-5">
          <ExportList items={items} downloadBase="/admin/settings/data/" timeZone={ctx.school.timeZone} />
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Trash2 className="size-4 text-danger" /> Deleting the school&apos;s data
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          If your school stops using VPS, you can ask for all of its data to be deleted. VPS processes the data on your school&apos;s behalf, so it is done on your written request:
        </p>
        <ol className="mt-4 space-y-3">
          {STEPS.map((s, n) => (
            <li key={n} className="flex items-start gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">{n + 1}</span>
              <p className="pt-1 text-sm">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-xs text-muted-foreground">VPS keeps one line saying the school&apos;s data was deleted, when, and who asked. Parents and teachers who are also at another school keep their login there.</p>
      </Card>
    </div>
  );
}
