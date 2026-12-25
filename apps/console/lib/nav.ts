import { Building2, Layers, LayoutDashboard, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import type { NavGroup } from "@erp/ui/shell";

/**
 * The console's pages. Items with a `permission` show only to that console
 * role (the session passes `role:<key>` as its grant); the API checks again
 * on every call.
 */
export const CONSOLE_NAV: NavGroup[] = [
  { label: "", items: [{ label: "Overview", href: "/", icon: LayoutDashboard, exact: true }] },
  {
    label: "Schools",
    items: [
      { label: "Schools", href: "/schools", icon: Building2, hint: "Onboard, brand, support, export" },
      { label: "Plans & modules", href: "/plans", icon: Layers },
    ],
  },
  {
    label: "Platform",
    items: [
      { label: "Apps", href: "/apps", icon: Smartphone, hint: "Which school each app reaches, which versions work" },
      { label: "Platform team", href: "/team", icon: ShieldCheck, permission: "role:super_admin" },
      { label: "Your account", href: "/account", icon: UserRound },
    ],
  },
];
