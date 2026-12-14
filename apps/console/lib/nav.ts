import {
  Building2,
  ChartColumnBig,
  FileArchive,
  History,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Palette,
  ShieldCheck,
} from "lucide-react";
import type { NavGroup, RoadmapItem } from "@erp/ui/shell";

/** Everything the platform console will hold, with the module that builds it (PLAN.md). */
export const ROADMAP: (RoadmapItem & { href: string; group: string })[] = [
  { group: "Schools", title: "Schools", href: "/schools", icon: Building2, module: 4, description: "Set up a new school in minutes: name, code, board, time zone, its first admin and its domain." },
  { group: "Schools", title: "Plans & modules", href: "/plans", icon: Layers, module: 4, description: "What each plan includes. Changing a school's plan trims the permissions it no longer covers." },
  { group: "Schools", title: "Brands & apps", href: "/brands", icon: Palette, module: 4, description: "Each school's logo, colours and app name, and the branded app build for its store listing." },
  { group: "Support", title: "Support access", href: "/support", icon: LifeBuoy, module: 4, description: "Open a school read-only with a reason. Every visit is logged and the school can see it." },
  { group: "Support", title: "Data exports", href: "/exports", icon: FileArchive, module: 4, description: "One school's data as a ZIP of CSVs and files, for a school that leaves or asks." },
  { group: "Insights", title: "Reports", href: "/reports", icon: ChartColumnBig, module: 4, description: "All schools at a glance: students, active users and fee totals, from a read-only replica role." },
  { group: "Platform", title: "Platform team", href: "/team", icon: ShieldCheck, module: 4, description: "Who works on the platform: Super admin, Onboarding and Support, each signing in with an authenticator code." },
  { group: "Platform", title: "Access log", href: "/access-log", icon: History, module: 4, description: "Every console visit into a school and every sensitive platform change." },
];

const groups = ["Schools", "Support", "Insights", "Platform"];

export const CONSOLE_NAV: NavGroup[] = [
  { label: "", items: [{ label: "Overview", href: "/", icon: LayoutDashboard, exact: true }] },
  ...groups.map((label) => ({
    label,
    items: ROADMAP.filter((r) => r.group === label).map((r) => ({ label: r.title, href: r.href, icon: r.icon, hint: `Module ${r.module}` })),
  })),
];

export function roadmapFor(pathname: string) {
  return ROADMAP.find((r) => pathname === r.href || pathname.startsWith(r.href + "/"));
}
