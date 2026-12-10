/** Each feature module's event handlers register themselves on import. */
import "@/server/core/people/handlers";
import "@/server/core/calendar/handlers";
import "@/server/modules/attendance/handlers";
import "@/server/modules/timetable/handlers";
import "@/server/modules/diary/handlers";
import "@/server/modules/assessments/handlers";
import "@/server/modules/announcements/handlers";
import "@/server/modules/requests/handlers";
import "@/server/core/notifications/delivery";
import "@/server/modules/fees/online";
import "@/server/modules/fees/reminders";
