import { GraduationCap, UserRound, Users } from "lucide-react";
import { formatPhone, type Me, type ParentPage, type StaffListItem, type StudentPage } from "@erp/contracts";
import type { SearchHit, SearchHitGroup } from "@erp/ui/shell";
import { api } from "./api";

const SHOW = 5;
const STATUS: Record<string, string> = { left: "Left", tc_issued: "TC issued" };

/**
 * The search box's records (the design's dashboard: "search by name, admission
 * number or mobile"). Each list is the one the person's role already opens,
 * with the same scope: a teacher who sees only their sections finds only those
 * students, and someone who can't see parents doesn't search them.
 */
export function recordSearch(me: Me) {
  const can = (p: string) => Boolean(me.permissions[p]);
  return async (q: string): Promise<SearchHitGroup[]> => {
    const looks: Promise<SearchHitGroup>[] = [];
    if (can("students.view"))
      looks.push(
        api.get<StudentPage>("/students", { query: { q, status: "all", limit: SHOW } }).then((p) => ({
          label: "Students",
          items: p.items.map((s): SearchHit => ({
            href: `/students/${s.id}`,
            label: s.name,
            hint: [s.classLabel, s.admissionNo].filter(Boolean).join(" · "),
            badge: STATUS[s.status],
            icon: GraduationCap,
          })),
        })),
      );
    if (can("guardians.view"))
      looks.push(
        api.get<ParentPage>("/parents", { query: { q, limit: SHOW } }).then((p) => ({
          label: "Parents",
          items: p.items.map((g): SearchHit => ({
            href: `/parents?open=${g.userId}`,
            label: g.name,
            hint: [formatPhone(g.phone), g.children.map((c) => c.name.split(" ")[0]).join(", ")].filter(Boolean).join(" · "),
            badge: g.app === "closed" ? "No access" : undefined,
            icon: Users,
          })),
        })),
      );
    if (can("staff.view"))
      looks.push(
        api.get<StaffListItem[]>("/staff", { query: { q, status: "all" } }).then((list) => ({
          label: "Staff",
          items: list.slice(0, SHOW).map((m): SearchHit => ({
            href: `/staff/${m.membershipId}`,
            label: m.name,
            hint: [m.role.name, m.employeeNo, formatPhone(m.phone)].filter(Boolean).join(" · "),
            badge: m.status === "suspended" ? "No access" : undefined,
            icon: UserRound,
          })),
        })),
      );
    // one list failing (a role changed meanwhile) shouldn't hide the others
    const settled = await Promise.allSettled(looks);
    return settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  };
}
