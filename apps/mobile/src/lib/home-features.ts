import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import type { Me, ModuleKey } from "@erp/contracts";
import type { Key } from "../i18n";

type Feature = { module: ModuleKey; icon: ComponentProps<typeof Ionicons>["name"]; title: Key; blurb: Key };
export type HomeKind = "parent" | "student" | "teacher" | "staff";

/** What each kind of person will find in the app as the later modules land (notices, attendance, the timetable, homework, exams and a family's fees are here already). */
const FEATURES: Record<HomeKind, Feature[]> = {
  parent: [],
  student: [],
  teacher: [],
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

export type TabKey = "home" | "attendance" | "fees" | "diary" | "results" | "classes" | "week" | "notices" | "requests" | "inbox" | "account";

/**
 * The bottom bar for each kind of person. Parents: Home, Attendance, Fees,
 * Results, More (the diary and requests are on Home and under More).
 * Students: Home, Attendance, Diary, Results, More (they don't pay fees).
 * Teachers: Home, My classes, Timetable, Requests, More. Other staff in the
 * app: Home, Notices, Requests, Alerts, More. A tab whose module the school's
 * plan leaves out is hidden; Notices and Alerts not on the bar are under More
 * (and Alerts behind the bell on Home).
 */
export const TABS: Record<HomeKind, TabKey[]> = {
  parent: ["home", "attendance", "fees", "results", "account"],
  student: ["home", "attendance", "diary", "results", "account"],
  teacher: ["home", "classes", "week", "requests", "account"],
  staff: ["home", "notices", "requests", "inbox", "account"],
};

const TAB_MODULE: Partial<Record<TabKey, ModuleKey>> = {
  attendance: "attendance",
  fees: "fees",
  diary: "homework",
  results: "exams",
  week: "timetable",
  notices: "notices",
};

/** The tabs this person sees on the bar: their kind's, less those the school's plan or their role leaves out. */
export function shownTabs(me: Me): Set<TabKey> {
  return new Set(
    TABS[homeKind(me)].filter((k) => {
      const module = TAB_MODULE[k];
      if (module && !me.modules.includes(module)) return false;
      return k !== "requests" || seesRequests(me);
    }),
  );
}

export type MoreLink = { key: string; icon: ComponentProps<typeof Ionicons>["name"]; title: Key; path: string; family?: boolean; badge?: "notices" | "inbox" };

/**
 * What More lists for this person: the pages that are not on their bar,
 * each where the school's plan and their role allow. Family pages open for
 * the child picked on Home.
 */
export function moreLinks(me: Me): MoreLink[] {
  const kind = homeKind(me);
  const on = shownTabs(me);
  const has = (m: ModuleKey) => me.modules.includes(m);
  const can = (p: string) => Boolean(me.permissions[p]);
  const links: (MoreLink | false)[] = [
    !on.has("notices") && has("notices") && { key: "notices", icon: "megaphone-outline", title: "notices.title", path: "/notices", badge: "notices" },
    !on.has("inbox") && { key: "inbox", icon: "notifications-outline", title: "inbox.title", path: "/inbox", badge: "inbox" },
  ];
  if (kind === "parent" || kind === "student") {
    links.push(
      !on.has("diary") && has("homework") && { key: "diary", icon: "book-outline", title: "tabs.diary", path: "/homework", family: true },
      !on.has("attendance") &&
        has("attendance") && { key: "attendance", icon: "calendar-outline", title: "feature.attendance", path: "/attendance", family: true },
      has("timetable") && { key: "timetable", icon: "time-outline", title: "tt.title", path: "/timetable", family: true },
      { key: "calendar", icon: "calendar-number-outline", title: "calendar.title", path: "/calendar", family: true },
      !on.has("fees") && has("fees") && { key: "fees", icon: "wallet-outline", title: "fees.title", path: "/fees", family: true },
      !on.has("requests") && seesRequests(me) && { key: "requests", icon: "chatbox-ellipses-outline", title: "tabs.requests", path: "/requests" },
    );
  } else {
    links.push(
      has("homework") && can("homework.post") && { key: "log", icon: "book-outline", title: "log.title", path: "/log" },
      has("exams") && (can("marks.enter") || can("marks.verify")) && { key: "marks", icon: "ribbon-outline", title: "marks.title", path: "/marks" },
      has("exams") && can("tests.manage") && { key: "tests", icon: "document-text-outline", title: "tests.title", path: "/tests" },
      has("timetable") && !on.has("week") && { key: "timetable", icon: "time-outline", title: "tt.title", path: "/timetable" },
      (can("calendar.view") || can("calendar.manage")) && { key: "calendar", icon: "calendar-number-outline", title: "calendar.title", path: "/calendar" },
    );
  }
  return links.filter((l): l is MoreLink => Boolean(l));
}

/** Parents raise requests for their children; teachers and office staff answer them (the school's plan permitting). */
export function seesRequests(me: Me) {
  if (!me.modules.includes("requests")) return false;
  const kind = homeKind(me);
  return kind === "parent" || (kind !== "student" && Boolean(me.permissions["requests.handle"]));
}

/** May this person write notices from the app (to their own classes, or the whole school)? */
export function canWriteNotices(me: Me) {
  return Boolean(me.permissions["notices.send_own"] || me.permissions["notices.send_school"]);
}
