import Link from "next/link";
import { notFound } from "next/navigation";
import { Award, CalendarCheck, CalendarClock, CalendarDays, Inbox, Megaphone, NotebookPen, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import { MobilePageTitle } from "@/components/mobile/bits";

/**
 * Tabs and links in the teacher and parent apps that point at screens still being built
 * (Modules 7–10). The real pages take over these paths as each module lands; anything
 * else stays a normal 404.
 */
const SOON: Record<string, { title: string; icon: LucideIcon; family: string; teacher: string }> = {
  attendance: { title: "Attendance", icon: CalendarCheck, family: "See each day your child was present, late or on leave.", teacher: "Mark your class in under a minute — everyone starts as present." },
  calendar: { title: "Calendar", icon: CalendarDays, family: "Holidays, events and PTMs for the year.", teacher: "Holidays, events and PTMs for the year." },
  timetable: { title: "Timetable", icon: CalendarClock, family: "Your child’s periods for each day of the week.", teacher: "Your periods for the day and the week." },
  diary: { title: "Diary", icon: NotebookPen, family: "Homework and class notes from teachers, every day.", teacher: "Send homework and class notes to your sections." },
  results: { title: "Results", icon: Award, family: "Test marks and report cards, including past years.", teacher: "Enter marks for your tests and exams." },
  requests: { title: "Requests", icon: Inbox, family: "Apply for leave or ask the school office to correct details.", teacher: "Leave applications and requests from parents." },
  announcements: { title: "Announcements", icon: Megaphone, family: "Messages from the school and your child’s teachers.", teacher: "Messages to your classes." },
};

export function ComingSoon({ surface, slug }: { surface: "family" | "teacher"; slug: string[] }) {
  const item = slug.length === 1 ? SOON[slug[0]] : undefined;
  if (!item) notFound();
  return (
    <div>
      <MobilePageTitle title={item.title} />
      <EmptyState
        icon={item.icon}
        title="Coming to the app soon"
        description={`${item[surface]} The school will let you know when it’s ready.`}
        action={
          <Button asChild variant="outline">
            <Link href={`/${surface}`}>Back to home</Link>
          </Button>
        }
      />
    </div>
  );
}
