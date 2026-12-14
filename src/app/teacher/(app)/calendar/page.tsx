import { getTeacherContext, withTeacher } from "@/server/context/teacher";
import { dayKinds, listEvents } from "@/server/core/calendar";
import { MobileMonth } from "@/components/calendar/agenda";
import { MonthNav } from "@/components/attendance/month-bits";
import { MobileEmpty, MobilePageTitle } from "@/components/mobile/bits";
import { isMonth, monthBounds, todayISO } from "@/lib/dates";

export const metadata = { title: "Calendar" };

export default async function TeacherCalendar({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const ctx = await getTeacherContext();
  const t = ctx.t;
  const today = todayISO(ctx.school.timeZone);
  const session = ctx.session;
  if (!session) return <MobileEmpty>{t.calendar.noSession}</MobileEmpty>;
  const first = session.startDate.slice(0, 7);
  const last = session.endDate.slice(0, 7);
  const want = isMonth(sp.month) ? sp.month : today.slice(0, 7);
  const month = want < first ? first : want > last ? last : want;
  const { start, end } = monthBounds(month);
  // Whole-school items plus anything for the classes this teacher teaches.
  const sections = ctx.perms.schoolWide("calendar.manage") ? ("all" as const) : ctx.teaching.map((x) => x.sectionId);
  const [items, kinds] = await withTeacher((tx) =>
    Promise.all([listEvents(tx, ctx.school.id, session.id, { from: start, to: end, sections }), dayKinds(tx, ctx.school.id, start, end, { session })]),
  );
  return (
    <div>
      <MobilePageTitle title={t.calendar.title} subtitle={t.teacher.session(session.name)} />
      <MonthNav month={month} href={(m) => `/teacher/calendar?month=${m}`} min={first} max={last} className="mb-3 justify-center" t={t} />
      <MobileMonth month={month} items={items} kinds={kinds} today={today} t={t} />
    </div>
  );
}
