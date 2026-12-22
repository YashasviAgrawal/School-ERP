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

type TabKey = "home" | "notices" | "requests" | "inbox" | "account";

/**
 * The tabs each kind of person gets. Later modules add theirs here (a
 * teacher's registers, a parent's fees); a tab whose module the school's
 * plan leaves out is hidden.
 */
export const TABS: Record<HomeKind, TabKey[]> = {
  parent: ["home", "notices", "requests", "inbox", "account"],
  student: ["home", "notices", "inbox", "account"],
  teacher: ["home", "notices", "requests", "inbox", "account"],
  staff: ["home", "notices", "requests", "inbox", "account"],
};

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
