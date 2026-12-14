import type { NextRequest } from "next/server";
import { getAdminContext, withAdmin } from "@/server/context/admin";
import { audit } from "@/server/core/audit";
import { CALENDAR_TYPES, listEvents, type CalendarType } from "@/server/core/calendar";
import { TYPE_STYLE } from "@/components/calendar/styles";
import { exportName, forbidden, listWorkbook, xlsxResponse } from "@/server/core/excel";

const SOURCE = {
  manual: "Added on the calendar",
  test: "Class test",
  exam: "Exam timetable",
} as const;

/** The whole session's calendar as Excel, with the page's type filter. */
export async function GET(req: NextRequest) {
  const ctx = await getAdminContext();
  if (!ctx.perms.moduleEnabled("calendar")) return forbidden("The calendar is not enabled for this school.");
  if (!ctx.perms.hasAny("calendar.manage", "calendar.view")) return forbidden("You don't have permission to see the calendar.");
  const session = ctx.session;
  if (!session) return forbidden("Create an academic session first.");
  const types = (req.nextUrl.searchParams.get("types") ?? "").split(",").filter((t): t is CalendarType => (CALENDAR_TYPES as readonly string[]).includes(t));
  const buf = await withAdmin(async (tx) => {
    const items = await listEvents(tx, ctx.school.id, session.id, {
      from: session.startDate,
      to: session.endDate,
      sections: "all",
      types,
    });
    await audit(tx, {
      schoolId: ctx.school.id,
      actorId: ctx.user.id,
      actorName: ctx.user.name,
      surface: "admin",
      action: "calendar.exported",
      entity: "calendar",
      summary: `Exported the ${session.name} calendar (${items.length} entries) to Excel`,
    });
    return listWorkbook({
      sheet: `Calendar ${session.name}`,
      columns: [
        { header: "From", width: 12, type: "date" },
        { header: "To", width: 12, type: "date" },
        { header: "Type", width: 12 },
        { header: "Title", width: 34 },
        { header: "Time", width: 13 },
        { header: "For", width: 24 },
        { header: "Details", width: 44 },
        { header: "Comes from", width: 20 },
      ],
      rows: items.map((e) => [
        e.startDate,
        e.endDate,
        TYPE_STYLE[e.type].label,
        e.title,
        e.startTime ? `${e.startTime.slice(0, 5)}${e.endTime ? `–${e.endTime.slice(0, 5)}` : ""}` : "All day",
        e.audienceLabel,
        e.description,
        SOURCE[e.source],
      ]),
    });
  });
  return xlsxResponse(buf, exportName(ctx.school, `calendar-${session.name.replace(/[^\w-]+/g, "-")}`));
}
