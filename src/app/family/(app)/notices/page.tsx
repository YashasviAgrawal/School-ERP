import { Megaphone } from "lucide-react";
import { getFamilyContext, withChild, yearPicker } from "@/server/context/family";
import { YearChip } from "@/components/family/years";
import { inbox } from "@/server/modules/announcements/service";
import { MobilePageTitle, SectionTitle } from "@/components/mobile/bits";
import { EmptyState } from "@/components/ui/display";
import { NoticeRow } from "@/components/announcements/notice-card";

export const metadata = { title: "Notices" };

export default async function FamilyNotices() {
  const { child, user, isCommonApp, t } = await getFamilyContext();
  if (!child.modules.includes("announcements"))
    return (
      <div>
        <MobilePageTitle title={t.notices.title} />
        <EmptyState icon={Megaphone} title={t.common.notUsed} description={t.notices.notSent(child.school.name)} />
      </div>
    );
  const list = await withChild(child.id, (tx) => inbox(tx, child.schoolId, { userId: user.id, role: "family", studentId: child.id }, { limit: 100, sessionId: child.sessionId }));
  const toAck = list.filter((n) => n.needsAck && !n.acknowledgedAt);
  const rest = list.filter((n) => !(n.needsAck && !n.acknowledgedAt));
  return (
    <div>
      <MobilePageTitle
        help={{ app: "family", topic: "notices" }}
        title={t.notices.title}
        subtitle={`${t.common.forName(child.firstName)}${isCommonApp ? ` · ${child.school.shortName ?? child.school.name}` : ""}`}
        action={<YearChip {...yearPicker(child)} />}
      />
      {!list.length ? (
        <EmptyState icon={Megaphone} title={t.notices.none} description={t.notices.noneHint(child.school.shortName ?? child.school.name, child.firstName)} />
      ) : (
        <>
          {toAck.length > 0 && (
            <>
              <SectionTitle>{t.notices.pleaseAck}</SectionTitle>
              <div className="space-y-2.5">
                {toAck.map((n) => (
                  <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} t={t} />
                ))}
              </div>
              {rest.length > 0 && <SectionTitle>{t.notices.all}</SectionTitle>}
            </>
          )}
          <div className="space-y-2.5">
            {rest.map((n) => (
              <NoticeRow key={n.id} n={n} href={`/family/notices/${n.id}`} t={t} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
