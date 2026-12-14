import { AppWindow, Building2, History, LayoutDashboard, Layers, LifeBuoy, PlusCircle } from "lucide-react";
import type { NavGroup } from "./admin-nav";

export const PLATFORM_NAV: NavGroup[] = [
  { label: "", items: [{ href: "/platform", label: "Overview", icon: LayoutDashboard, exact: true }] },
  {
    label: "Schools",
    items: [
      { href: "/platform/schools", label: "All schools", icon: Building2, permission: ["platform.schools.view"] },
      { href: "/platform/schools/new", label: "Onboard a school", icon: PlusCircle, permission: ["platform.schools.manage"] },
      { href: "/platform/support", label: "Support access", icon: LifeBuoy, permission: ["platform.support_access"] },
    ],
  },
  {
    label: "Platform",
    items: [
      { href: "/platform/plans", label: "Plans & modules", icon: Layers, permission: ["platform.schools.view"] },
      { href: "/platform/clients", label: "App clients", icon: AppWindow, permission: ["platform.clients.manage"] },
      { href: "/platform/audit", label: "Audit log", icon: History, permission: ["platform.audit.view"] },
    ],
  },
];
