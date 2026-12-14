import { asOfDay, getFamilyContext, withChild } from "@/server/context/family";
import { academicSessions } from "@/server/core/academics/schema";
import { dayKinds, listEvents } from "@/server/core/calendar";
import { MobileMonth } from "@/components/calendar/agenda";
import { MonthNav } from "@/components/attendance/month-bits";
import { MobileEmpty, MobilePageTitle } from "@/components/mobile/bits";
import { isMonth, monthBounds } from "@/lib/dates";
import { eq } from "drizzle-orm";

export const metadata = { title: "Calendar" };

export default async function FamilyCalendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const { child, t } = await getFamilyContext();
  const today = asOfDay(child);
  if (!child.sessionId) return <MobileEmpty>{t.calendar.noSession}</MobileEmpty>;
  const sessionId = child.sessionId;
  const data = await withChild(child.id, async (tx) => {
    const [session] = await tx.select().from(academicSessions).where(eq(academicSessions.id, sessionId));
    const first = session.startDate.slice(0, 7);
    const last = session.endDate.slice(0, 7);
    const want = isMonth(sp.month) ? sp.month : today.slice(0, 7);
    const month = want < first ? first : want > last ? last : want;
    const { start, end } = monthBounds(month);
    const [items, kinds] = await Promise.all([
      listEvents(tx, child.schoolId, sessionId, { from: start, to: end, sections: child.sectionId ? [child.sectionId] : [] }),
      dayKinds(tx, child.schoolId, start, end, { session, sectionId: child.sectionId }),
    ]);
    return { month, first, last, items, kinds, sessionName: session.name };
  });
  return (
    <div>
      <MobilePageTitle title={t.calendar.title} subtitle={child.classLabel ? `${child.firstName} · ${t.common.classLabel(child.classLabel)}` : data.sessionName} />
      <MonthNav month={data.month} href={(m) => `/family/calendar?month=${m}`} min={data.first} max={data.last} className="mb-3 justify-center" t={t} />
      <MobileMonth month={data.month} items={data.items} kinds={data.kinds} today={child.pastYear ? "" : today} t={t} />
    </div>
  );
}
