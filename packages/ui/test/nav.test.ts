import { describe, expect, it } from "vitest";
import { Building2, Users } from "lucide-react";
import { activeArea, activeItem, areaGroups, areaHome, breadcrumbs, visibleAreas, visibleNav, type NavArea, type NavGroup } from "../src/shell/nav";

const nav: NavGroup[] = [
  { label: "", items: [{ label: "Overview", href: "/", icon: Users, exact: true }] },
  { label: "Schools", items: [{ label: "Schools", href: "/schools", icon: Building2, permission: "schools.view" }] },
  {
    label: "People",
    items: [
      { label: "Students", href: "/students", icon: Users, module: "people" },
      { label: "Import", href: "/students/import", icon: Users, module: "people" },
    ],
  },
];

describe("shell navigation", () => {
  it("picks the most specific item for a path", () => {
    expect(activeItem(nav, "/students/import/step-2")?.item.label).toBe("Import");
    expect(activeItem(nav, "/students/42")?.item.label).toBe("Students");
    expect(activeItem(nav, "/")?.item.label).toBe("Overview");
    expect(activeItem(nav, "/nowhere")).toBeUndefined();
  });

  it("builds breadcrumbs: group, page, then deeper segments, skipping ids and a repeated name", () => {
    expect(breadcrumbs(nav, "/students/0b4c5e1a-6c1d-4a0e-9a35-0f6a1c2b3d4e/edit-profile")).toEqual([
      { label: "People" },
      { label: "Students", href: "/students" },
      { label: "Edit Profile", href: "/students/0b4c5e1a-6c1d-4a0e-9a35-0f6a1c2b3d4e/edit-profile" },
    ]);
    expect(breadcrumbs(nav, "/schools")).toEqual([{ label: "Schools", href: "/schools" }]);
    // a grouping segment before an id has no page of its own: left out, as is the id
    expect(breadcrumbs(nav, "/students/classes/0b4c5e1a-6c1d-4a0e-9a35-0f6a1c2b3d4e")).toEqual([{ label: "People" }, { label: "Students", href: "/students" }]);
  });

  it("hides items the person can't use and groups left empty", () => {
    const v = visibleNav(nav, ["students.view"], ["people"]);
    expect(v.map((g) => g.label)).toEqual(["", "People"]);
    expect(visibleNav(nav, ["schools.view"], []).flatMap((g) => g.items.map((i) => i.label))).toEqual(["Overview", "Schools"]);
    // before sign-in exists, no grants given: everything shows
    expect(visibleNav(nav).flatMap((g) => g.items)).toHaveLength(4);
  });

  it("shows an item that names several permissions to anyone holding one of them", () => {
    const exams: NavGroup[] = [{ label: "Exams", items: [{ label: "Exams", href: "/exams", icon: Users, permission: ["exams.manage", "marks.enter"] }] }];
    expect(visibleNav(exams, ["marks.enter"]).flatMap((g) => g.items)).toHaveLength(1);
    expect(visibleNav(exams, ["exams.manage", "students.view"]).flatMap((g) => g.items)).toHaveLength(1);
    expect(visibleNav(exams, ["students.view"])).toEqual([]);
  });
});

const areas: NavArea[] = [
  { key: "dashboard", label: "Dashboard", icon: Users, href: "/", exact: true },
  {
    key: "teachers",
    label: "Teachers",
    icon: Users,
    items: [
      { label: "All teachers", href: "/staff", icon: Users, permission: "staff.view" },
      { label: "Timetable", href: "/timetable", icon: Users, permission: "timetable.view" },
    ],
  },
  {
    key: "settings",
    label: "Settings",
    icon: Building2,
    items: [
      { label: "School profile", href: "/settings", icon: Building2, permission: "settings.manage" },
      { label: "Bell timings", href: "/timetable/bells", icon: Building2, permission: "timetable.view" },
    ],
  },
  { key: "reports", label: "Reports", icon: Building2, href: "/reports", permission: ["fees.view", "audit.view"] },
];

describe("menu areas", () => {
  it("keeps only what a person can open, and drops an area left empty", () => {
    const seen = visibleAreas(areas, ["timetable.view"]);
    expect(seen.map((a) => a.key)).toEqual(["dashboard", "teachers", "settings"]);
    expect(seen[1].items!.map((i) => i.label)).toEqual(["Timetable"]);
    // an area opens on the first page the person may see
    expect(areaHome(seen[1])).toBe("/timetable");
    expect(visibleAreas(areas, ["audit.view"]).map((a) => a.key)).toEqual(["dashboard", "reports"]);
  });

  it("finds the area of a page by the longest match across every area", () => {
    expect(activeArea(areas, "/timetable/bells")?.area.key).toBe("settings");
    expect(activeArea(areas, "/timetable/bells")?.item?.label).toBe("Bell timings");
    expect(activeArea(areas, "/timetable/teachers")?.area.key).toBe("teachers");
    expect(activeArea(areas, "/staff/42")?.item?.label).toBe("All teachers");
    // a single page is its own area, with no entry inside it
    expect(activeArea(areas, "/reports")).toEqual({ area: areas[3], item: undefined });
    expect(activeArea(areas, "/account")).toBeUndefined();
  });

  it("groups areas for search and breadcrumbs, single pages together first", () => {
    const groups = areaGroups(areas);
    expect(groups.map((g) => g.label)).toEqual(["", "Teachers", "Settings"]);
    expect(groups[0].items.map((i) => i.label)).toEqual(["Dashboard", "Reports"]);
    expect(breadcrumbs(groups, "/timetable/bells").map((c) => c.label)).toEqual(["Settings", "Bell timings"]);
  });
});
