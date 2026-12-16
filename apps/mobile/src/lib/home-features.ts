import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, ModuleKey } from "@erp/contracts";
import type { Key } from "../i18n";

type Feature = { module: ModuleKey; icon: ComponentProps<typeof Ionicons>["name"]; title: Key; blurb: Key };
export type HomeKind = "parent" | "student" | "teacher" | "staff";

/** What each kind of person will find in the app as the later modules land (notices, attendance and the timetable are here already). */
const FEATURES: Record<HomeKind, Feature[]> = {
  parent: [
    { module: "homework", icon: "book", title: "feature.homework", blurb: "feature.homework.parent" },
    { module: "report_cards", icon: "ribbon", title: "feature.results", blurb: "feature.results.parent" },
    { module: "fees", icon: "wallet", title: "feature.fees", blurb: "feature.fees.parent" },
  ],
  student: [
    { module: "homework", icon: "book", title: "feature.homework", blurb: "feature.homework.student" },
    { module: "report_cards", icon: "ribbon", title: "feature.reportCards", blurb: "feature.reportCards.student" },
  ],
  teacher: [
    { module: "homework", icon: "create", title: "feature.dailyLog", blurb: "feature.dailyLog.teacher" },
    { module: "exams", icon: "stats-chart", title: "feature.marks", blurb: "feature.marks.teacher" },
  ],
  staff: [{ module: "fees", icon: "wallet", title: "feature.collections", blurb: "feature.collections.staff" }],
};

/** Which home this person gets: by audience, with teachers apart from other staff. */
export function homeKind(me: Me): HomeKind {
  if (me.role.audience === "parent") return "parent";
  if (me.role.audience === "student") return "student";
  return me.role.key === "teacher" ? "teacher" : "staff";
}

/** The features coming to this person's home, limited to the school's plan. */
export function upcomingFeatures(me: Me) {
  return FEATURES[homeKind(me)].filter((f) => me.modules.includes(f.module));
}

type TabKey = "home" | "notices" | "inbox" | "account";

/**
 * The tabs each kind of person gets. Later modules add theirs here (a
 * teacher's registers, a parent's fees); a tab whose module the school's
 * plan leaves out is hidden.
 */
export const TABS: Record<HomeKind, TabKey[]> = {
  parent: ["home", "notices", "inbox", "account"],
  student: ["home", "notices", "inbox", "account"],
  teacher: ["home", "notices", "inbox", "account"],
  staff: ["home", "notices", "inbox", "account"],
};

/** May this person write notices from the app (to their own classes, or the whole school)? */
export function canWriteNotices(me: Me) {
  return Boolean(me.permissions["notices.send_own"] || me.permissions["notices.send_school"]);
}
