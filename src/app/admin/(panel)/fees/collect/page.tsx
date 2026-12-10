import Link from "next/link";
import { ChevronRight, HandCoins, Search } from "lucide-react";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { findStudents } from "@/server/modules/fees/collect";
import { duesFor } from "@/server/modules/fees/dues";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/display";
import { Avatar } from "@/components/ui/misc";
import { ModuleOff, NoAccess } from "@/components/common/states";
import { UrlSearch } from "@/components/common/url-search";
import { DueBadge, Money } from "@/components/fees/bits";
import { todayISO } from "@/lib/dates";

export const metadata = { title: "Collect fee" };

/** The counter: find the student by name, admission number or a parent's mobile, then collect on their page. */
export default async function CollectPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("fees")) return <ModuleOff name="Fees" />;
  if (!ctx.perms.has("fees.collect")) return <NoAccess what="collect fees" />;
  const q = (await searchParams).q?.trim().slice(0, 60) ?? "";
  const today = todayISO(ctx.school.timeZone);
  const sessionId = ctx.session?.id ?? null;
  const rows = sessionId && q.length >= 2
    ? await withAdmin(async (tx) => {
        const found = await findStudents(tx, ctx.school.id, sessionId, q, 15);
        const dues = await duesFor(tx, ctx.school.id, sessionId, { studentIds: found.map((f) => f.id), asOf: today });
        return found.map((f) => ({ ...f, dues: dues.get(f.id) ?? null }));
      })
    : [];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Fees" title="Collect fee" description="Find the student, then take the payment on their fee page. A receipt is ready to print straight away." />
      <Card className="p-4">
        <UrlSearch placeholder="Name, admission no. or parent's mobile" className="sm:max-w-none [&_input]:h-12 [&_input]:text-base" />
      </Card>
      <div className="mt-4">
        {q.length < 2 ? (
          <EmptyState icon={Search} title="Who is paying?" description="Type at least two letters of the name, the admission number, or six digits of a parent's mobile." />
        ) : !rows.length ? (
          <EmptyState icon={Search} title="No student found" description={`Nothing matches “${q}”. Check the spelling, or try the admission number.`} />
        ) : (
          <Card className="divide-y overflow-hidden">
            {rows.map((r) => {
              const d = r.dues;
              const status = !d || d.structure !== "published" ? "none" : d.totals.overdue > 0 ? "overdue" : d.totals.due > 0 ? "due" : "paid";
              return (
                <Link key={r.id} href={`/admin/fees/students/${r.id}`} className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-muted/40">
                  <Avatar name={r.name} src={r.photoUrl} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.admissionNo}
                      {r.classLabel ? ` · ${r.classLabel}` : " · not in a class this session"}
                    </p>
                  </div>
                  <div className="hidden text-right sm:block">
                    {d && d.totals.due > 0 && <Money value={d.totals.due} className="block font-semibold" />}
                    <DueBadge status={status} />
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              );
            })}
          </Card>
        )}
      </div>
      <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <HandCoins className="size-3.5" /> Cash, UPI, cheque, card and bank transfers are all recorded here. Online payments by parents arrive on their own.
      </p>
    </div>
  );
}
