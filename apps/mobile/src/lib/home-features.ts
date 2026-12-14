import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, ModuleKey } from "@erp/contracts";

type Feature = { module: ModuleKey; icon: ComponentProps<typeof Ionicons>["name"]; title: string; blurb: string };

/** What each kind of person will find in the app, as the later modules land. */
const FEATURES: Record<"parent" | "student" | "teacher" | "staff", Feature[]> = {
  parent: [
    { module: "attendance", icon: "calendar", title: "Attendance", blurb: "Present or absent each day, the moment the register is marked" },
    { module: "homework", icon: "book", title: "Homework and the daily log", blurb: "What was taught today and what is due" },
    { module: "notices", icon: "megaphone", title: "Notices", blurb: "Holidays, meetings and messages from the school" },
    { module: "report_cards", icon: "ribbon", title: "Results", blurb: "Marks and report cards to read and download" },
    { module: "fees", icon: "wallet", title: "Fees", blurb: "What is due, pay online and keep every receipt" },
  ],
  student: [
    { module: "timetable", icon: "time", title: "Timetable", blurb: "Your periods for the day and the week" },
    { module: "homework", icon: "book", title: "Homework", blurb: "What is due and when" },
    { module: "notices", icon: "megaphone", title: "Notices", blurb: "News from your school and class" },
    { module: "report_cards", icon: "ribbon", title: "Report cards", blurb: "Your marks and results" },
  ],
  teacher: [
    { module: "attendance", icon: "checkbox", title: "Registers", blurb: "Mark your class present or absent in a few taps" },
    { module: "timetable", icon: "time", title: "Your timetable", blurb: "Today's periods, with any cover you are given" },
    { module: "homework", icon: "create", title: "Daily log and homework", blurb: "Record what you taught and set homework" },
    { module: "exams", icon: "stats-chart", title: "Marks", blurb: "Enter marks for your subjects" },
    { module: "notices", icon: "megaphone", title: "Notices", blurb: "Messages from the school office" },
  ],
  staff: [
    { module: "attendance", icon: "people", title: "Today's attendance", blurb: "Across the school, class by class" },
    { module: "fees", icon: "wallet", title: "Collections", blurb: "Fees received today and what is overdue" },
    { module: "notices", icon: "megaphone", title: "Notices", blurb: "Send and read school notices" },
  ],
};

/** Which home this person gets: by audience, with teachers apart from other staff. */
export function homeKind(me: Me): keyof typeof FEATURES {
  if (me.role.audience === "parent") return "parent";
  if (me.role.audience === "student") return "student";
  return me.role.key === "teacher" ? "teacher" : "staff";
}

/** The features coming to this person's home, limited to the school's plan. */
export function upcomingFeatures(me: Me) {
  return FEATURES[homeKind(me)].filter((f) => me.modules.includes(f.module));
}
