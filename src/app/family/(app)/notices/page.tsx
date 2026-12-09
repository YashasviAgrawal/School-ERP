import { Megaphone } from "lucide-react";
import { getFamilyContext, withChild } from "@/server/context/family";
import { inbox } from "@/server/modules/announcements/service";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { NoticeRow } from "@/components/announcements/notice-card";

export const metadata = { title: "Notices" };

export default async function FamilyNotices() {
  const { child, user, isCommonApp } = await getFamilyContext();
  if (!child.modules.includes("announcements"))
    return (
      <div>
        <MobilePageTitle title="Notices" />
        <EmptyState icon={Megaphone} title="Not used by the school" description={`${child.school.name} doesn't send notices through the app.`} />
      </div>
    );
  const list = await withChild(child.id, (tx) => inbox(tx, child.schoolId, { userId: user.id, role: "family", studentId: child.id }, { limit: 100 }));
  const toAck = list.filter((n) => n.needsAck && !n.acknowledgedAt);
  const rest = list.filter((n) => !(n.needsAck && !n.acknowledgedAt));
  return (
    <div>
      <MobilePageTitle title="Notices" subtitle={`For ${child.firstName}${isCommonApp ? ` · ${child.school.shortName ?? child.school.name}` : ""}`} />
      {!list.length ? (
        <EmptyState icon={Megaphone} title="No notices yet" description={`Notices from ${child.school.shortName ?? child.school.name} and ${child.firstName}'s teachers show up here, with an alert on your phone.`} />
      ) : (
        <>
          {toAck.length > 0 && (
            <>
              <SectionTitle>Please acknowledge</SectionTitle>
              <div className="space-y-2.5">
                {toAck.map((n) => (
                  <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} />
                ))}
              </div>
              {rest.length > 0 && <SectionTitle>All notices</SectionTitle>}
            </>
          )}
          <div className="space-y-2.5">
            {rest.map((n) => (
              <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
