/**
 * The first-launch tour and the help clips (doc, ease-of-use guidelines: "A
 * three-screen tour on first launch and a short help clip on each main
 * screen"). The tour is remembered per person and per app; the clips have the
 * same steps in English and Hindi, each with its picture.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { withSystem } from "@/server/db/tenant";
import { sqlClient } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";
import { markTourSeen, tourSeen, tourStatus } from "@/server/core/onboarding/tour";
import { GET as tourGET, POST as tourPOST } from "@/app/api/[surface]/v1/me/tour/route";
import { GET as configGET } from "@/app/api/[surface]/v1/config/route";
import { HELP_ICONS } from "@/components/onboarding/help-clip";
import { en } from "@/lib/i18n/en";
import { hi } from "@/lib/i18n/hi";
import { brandRootCss, brandStyle } from "@/lib/utils";
import { call, twoSchools } from "./helpers/two-schools";

const { w, SHARED, setup, cleanup, token, parentA, teacherA, adminA } = twoSchools({ hex: "e7e7", code: "TOUR", prefix: "9876541" });
let shared = "";

beforeAll(async () => {
  await setup();
  shared = (await withSystem((tx) => tx.select({ id: users.id }).from(users).where(eq(users.mobile, SHARED))))[0].id;
}, 60_000);

afterAll(async () => {
  await cleanup();
  await sqlClient.end();
});

const seenList = async (id: string) => (await withSystem((tx) => tx.select({ s: users.toursSeen }).from(users).where(eq(users.id, id))))[0].s;

describe("first-launch tour", () => {
  it("a new teacher and a new parent have not seen it; config says so, and the admin panel has none", async () => {
    const teacher = await call(configGET, "/api/teacher/v1/config", { surface: "teacher" }, { token: await teacherA() });
    expect(teacher.status, teacher.text).toBe(200);
    expect(teacher.json.tour).toEqual({ seen: false });
    const family = await call(configGET, "/api/family/v1/config", { surface: "family" }, { token: await parentA() });
    expect(family.json.tour).toEqual({ seen: false });
    const admin = await call(configGET, "/api/admin/v1/config", { surface: "admin" }, { token: await adminA() });
    expect(admin.json).not.toHaveProperty("tour");
    // without a login there is nothing to remember
    const anon = await call(configGET, "/api/teacher/v1/config", { surface: "teacher" });
    expect(anon.json).not.toHaveProperty("tour");
  });

  it("is remembered per app: a teacher who is also a parent still gets the parent app's tour", async () => {
    const asTeacher = await token({ sub: shared, srf: "teacher", sch: w.A.id });
    const asParent = await token({ sub: shared, srf: "family", stu: [w.A.kid, w.B.kid] });

    const done = await call(tourPOST, "/api/teacher/v1/me/tour", { surface: "teacher" }, { token: asTeacher, method: "POST" });
    expect(done.status, done.text).toBe(200);
    expect(done.json).toEqual({ app: "teacher", seen: true });
    expect((await call(tourGET, "/api/teacher/v1/me/tour", { surface: "teacher" }, { token: asTeacher })).json.seen).toBe(true);
    expect((await call(tourGET, "/api/family/v1/me/tour", { surface: "family" }, { token: asParent })).json).toEqual({ app: "family", seen: false });
    expect((await call(configGET, "/api/family/v1/config", { surface: "family" }, { token: asParent })).json.tour).toEqual({ seen: false });

    await call(tourPOST, "/api/family/v1/me/tour", { surface: "family" }, { token: asParent, method: "POST" });
    expect((await call(configGET, "/api/family/v1/config", { surface: "family" }, { token: asParent })).json.tour).toEqual({ seen: true });
    expect([...(await seenList(shared))].sort()).toEqual(["family", "teacher"]);
  });

  it("finishing twice keeps one entry, and only the caller's own row changes", async () => {
    await markTourSeen(w.A.teacher, "teacher");
    await markTourSeen(w.A.teacher, "teacher");
    expect(await seenList(w.A.teacher)).toEqual(["teacher"]);
    expect(await tourStatus(w.A.teacher, "teacher")).toEqual({ app: "teacher", seen: true });
    // School B's teacher and School A's parent are untouched
    expect(await seenList(w.B.teacher)).toEqual([]);
    expect(await seenList(w.A.parent)).toEqual([]);
  });

  it("refuses a missing token, the wrong app's token and surfaces without a tour", async () => {
    expect((await call(tourPOST, "/api/teacher/v1/me/tour", { surface: "teacher" }, { method: "POST" })).status).toBe(401);
    // a parent's token can't mark the teacher app's tour
    expect((await call(tourPOST, "/api/teacher/v1/me/tour", { surface: "teacher" }, { token: await parentA(), method: "POST" })).status).toBe(401);
    expect((await call(tourGET, "/api/admin/v1/me/tour", { surface: "admin" }, { token: await adminA() })).status).toBe(404);
    expect((await call(tourGET, "/api/platform/v1/me/tour", { surface: "platform" })).status).toBe(404);
    expect(await seenList(w.A.parent)).toEqual([]);
  });

  it("reads a missing list as not seen", () => {
    expect(tourSeen({ toursSeen: null }, "family")).toBe(false);
    expect(tourSeen({ toursSeen: ["teacher"] }, "family")).toBe(false);
    expect(tourSeen({ toursSeen: ["teacher"] }, "teacher")).toBe(true);
  });
});

describe("tour and help clip content", () => {
  it("the tour has three screens per app (the parent's second one depends on brothers and sisters)", () => {
    for (const d of [en, hi]) {
      expect(Object.keys(d.tour.teacher)).toEqual(["today", "attendance", "work"]);
      expect(Object.keys(d.tour.family)).toEqual(["today", "children", "tabs", "leave"]);
      for (const s of [...Object.values(d.tour.teacher), ...Object.values(d.tour.family)]) {
        expect(s.title.length).toBeGreaterThan(5);
        expect(s.body.length).toBeGreaterThan(20);
      }
      expect(d.tour.mock.students.split(",")).toHaveLength(5);
    }
  });

  it("every main screen has a clip of three steps, in both languages, each with its picture", () => {
    const screens = {
      family: ["home", "diary", "results", "requests", "attendance", "notices", "timetable", "fees"],
      teacher: ["home", "classes", "timetable", "requests", "attendance", "diary", "marks", "announcements"],
    } as const;
    for (const app of ["family", "teacher"] as const) {
      expect(Object.keys(en.help[app]).sort()).toEqual([...screens[app]].sort());
      expect(Object.keys(HELP_ICONS[app]).sort()).toEqual([...screens[app]].sort());
      for (const topic of screens[app]) {
        const e = (en.help[app] as Record<string, { steps: { t: string; b: string }[] }>)[topic];
        const h = (hi.help[app] as Record<string, { steps: { t: string; b: string }[] }>)[topic];
        expect(e.steps, `${app}.${topic}`).toHaveLength(3);
        expect(h.steps, `${app}.${topic}`).toHaveLength(3);
        expect((HELP_ICONS[app] as Record<string, unknown[]>)[topic], `${app}.${topic}`).toHaveLength(3);
        // plain, short lines: a step fits on a phone without scrolling
        for (const s of [...e.steps, ...h.steps]) expect(s.b.length, `${app}.${topic}: ${s.b}`).toBeLessThan(130);
      }
    }
  });

  it("says the same facts as the screens it explains", () => {
    // the attendance clip matches the register: everyone starts present, a tap cycles absent, late, leave
    expect(en.help.teacher.attendance.steps[1].b).toMatch(/absent.*late.*leave/);
    // marks codes match the entry screen's own hint
    expect(en.teacher.mk.useNumber).toContain("AB");
    expect(en.help.teacher.marks.steps[1].b).toContain("AB");
    expect(en.help.teacher.marks.steps[1].b).toContain("EX");
    expect(en.help.family.requests.steps[0].b).toContain(en.requests.applyLeave);
    expect(hi.help.family.requests.steps[0].b).toContain(hi.requests.applyLeave);
    expect(hi.help.family.notices.steps[1].b).toContain(hi.notices.acknowledge);
    expect(hi.help.family.diary.steps[2].b).toContain(hi.diary.markSeen);
  });
});

describe("school colour on the tour, clips and every sheet", () => {
  it("themes primary buttons as well as the brand, inside the page and on :root for dialogs", () => {
    const vars = brandStyle("#0d9488") as Record<string, string>;
    expect(vars).toMatchObject({ "--brand": "#0d9488", "--primary": "#0d9488", "--ring": "#0d9488", "--primary-foreground": vars["--brand-foreground"] });
    expect(brandRootCss("#0d9488")).toBe(`:root{--brand:#0d9488;--brand-foreground:${vars["--brand-foreground"]};--primary:#0d9488;--primary-foreground:${vars["--brand-foreground"]};--ring:#0d9488}`);
    // a light colour gets dark text
    expect((brandStyle("#fde68a") as Record<string, string>)["--primary-foreground"]).toBe("#111827");
  });

  it("writes nothing for a value that is not a plain hex colour", () => {
    for (const bad of [null, undefined, "", "red", "#12345", "#0d9488;}body{display:none", "</style><script>"]) expect(brandRootCss(bad)).toBeNull();
  });
});
