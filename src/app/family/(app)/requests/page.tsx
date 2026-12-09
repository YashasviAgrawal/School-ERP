import Link from "next/link";
import { CalendarOff, ChevronRight, Inbox, Plus } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { familyList, listTypes } from "@/server/modules/requests/service";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { KindIcon } from "@/components/requests/styles";
import { RequestList } from "@/components/requests/view";
import { typeText } from "@/lib/i18n";

export const metadata = { title: "Requests" };

export default async function FamilyRequests() {
  const { child, t } = await getFamilyContext();
  if (!child.modules.includes("requests"))
    return (
      <div>
        <MobilePageTitle title={t.requests.title} />
        <EmptyState icon={Inbox} title={t.common.notUsed} description={t.requests.notTaken(child.school.name)} />
      </div>
    );
  const { types, list } = await withChild(child.id, async (tx) => ({
    types: child.readOnly ? [] : await listTypes(tx, child.schoolId, { activeOnly: true }),
    list: await familyList(tx, child.schoolId, child.id, 50, null, child.sessionId),
  }));
  const open = list.filter((r) => r.status === "submitted" || r.status === "in_review");
  const done = list.filter((r) => !(r.status === "submitted" || r.status === "in_review"));
  const leave = types.find((x) => x.kind === "leave");
  return (
    <div>
      <MobilePageTitle help={{ app: "family", topic: "requests" }}
        title={t.requests.title}
        subtitle={t.common.forName(child.firstName)}
        action={
          types.length ? (
            <Button asChild size="sm">
              <Link href="/family/requests/new">
                <Plus /> {t.requests.new}
              </Link>
            </Button>
          ) : undefined
        }
      />

      {types.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5">
          {leave && (
            <Link href={`/family/requests/new?type=${leave.id}`} className="col-span-2 flex items-center gap-3 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 p-4 text-white shadow-lifted transition active:scale-[0.99]">
              <span className="flex size-11 items-center justify-center rounded-xl bg-white/20">
                <CalendarOff className="size-6" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold">{t.requests.applyLeave}</span>
                <span className="block text-sm opacity-85">{t.requests.applyLeaveHint(child.firstName)}</span>
              </span>
              <ChevronRight className="size-5 opacity-80" />
            </Link>
          )}
          {types
            .filter((x) => x.id !== leave?.id)
            .slice(0, 4)
            .map((x) => (
              <Link key={x.id} href={`/family/requests/new?type=${x.id}`} className="flex flex-col gap-2 rounded-2xl border bg-card p-3.5 shadow-soft transition active:scale-[0.98]">
                <KindIcon kind={x.kind} className="size-9" />
                <span className="text-sm font-semibold leading-tight">{typeText(t, x.name)}</span>
              </Link>
            ))}
        </div>
      )}

      {!list.length ? (
        <div className="mt-6">
          <EmptyState icon={Inbox} title={t.requests.none} description={child.readOnly ? t.requests.left(child.firstName) : t.requests.noneHint} />
        </div>
      ) : (
        <>
          {open.length > 0 && (
            <>
              <SectionTitle>{t.requests.waiting}</SectionTitle>
              <RequestList rows={open} hrefFor={(id) => `/family/requests/${id}`} show="type" t={t} />
            </>
          )}
          {done.length > 0 && (
            <>
              <SectionTitle>{t.requests.earlier}</SectionTitle>
              <RequestList rows={done} hrefFor={(id) => `/family/requests/${id}`} show="type" t={t} />
            </>
          )}
        </>
      )}
    </div>
  );
}
