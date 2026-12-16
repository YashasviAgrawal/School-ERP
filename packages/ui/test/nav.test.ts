import { describe, expect, it } from "vitest";
import { Building2, Users } from "lucide-react";
import { activeItem, breadcrumbs, visibleNav, type NavGroup } from "../src/shell/nav";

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
