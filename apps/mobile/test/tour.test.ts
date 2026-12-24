import { describe, expect, it } from "vitest";
import { en, hi, type Key } from "../src/i18n/strings";
import type { Kv } from "../src/lib/offline-core";
import { HELP, TOUR, TOUR_KINDS, createTour, helpFor, type HelpTopic } from "../src/lib/tour-core";

const memoryKv = (seed: Record<string, string> = {}): Kv & { data: Map<string, string> } => {
  const data = new Map<string, string>(Object.entries(seed));
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => void (v === null ? data.delete(k) : data.set(k, v)),
  };
};

const tourKeys = (): Key[] => TOUR_KINDS.flatMap((k) => TOUR[k].flatMap((s) => [s.title, s.body, ...s.points.map((p) => p.text)]));
const helpKeys = (): Key[] => (Object.keys(HELP) as HelpTopic[]).flatMap((t) => Object.values(HELP[t]).flat());

describe("the first-launch tour", () => {
  it("has three screens for every kind of person, each with a title, a line and at least one point", () => {
    for (const kind of TOUR_KINDS) {
      expect(TOUR[kind]).toHaveLength(3);
      for (const s of TOUR[kind]) expect(s.points.length).toBeGreaterThan(0);
    }
  });

  it("is written in English and Hindi", () => {
    for (const k of [...tourKeys(), ...helpKeys()]) {
      expect(en[k], k).toBeTruthy();
      expect(hi[k], k).toBeTruthy();
      expect(hi[k], k).not.toBe(en[k]);
    }
  });

  it("names buttons by the words the app shows on them, in both languages", () => {
    // a word in quotes (the Hindi text) is a button or tab: it must be one of the app's own Hindi labels
    const labels = new Set(Object.values(hi));
    for (const k of [...tourKeys(), ...helpKeys()]) {
      for (const m of hi[k].matchAll(/"([^"]+)"/g)) expect(labels.has(m[1]!), `${k}: ${m[1]}`).toBe(true);
    }
    // the English steps use the labels as written on the screens
    expect(en["help.diary.seen"]).toContain(en["diary.markSeen"]);
    expect(en["help.results.2"]).toContain(en["exams.showSubjects"]);
    expect(en["help.results.3"]).toContain(en["exams.download"]);
    expect(en["help.classes.2"]).toContain(en["reg.save"]);
    expect(en["help.requests.parent.1"]).toContain(en["req.new"]);
    expect(en["help.notices.sent"]).toContain(en["notices.sent"]);
    expect(hi["help.diary.seen"]).toContain(hi["diary.markSeen"]);
    expect(hi["help.classes.2"]).toContain(hi["reg.save"]);
  });

  it("shows once for each kind of person on a phone, and again when asked", async () => {
    const kv = memoryKv();
    const t = createTour(kv);
    expect(t.getState().ready).toBe(false);
    await t.start();
    expect(t.getState()).toMatchObject({ ready: true, seen: { parent: false, teacher: false } });

    await t.done("teacher");
    expect(t.getState().seen.teacher).toBe(true);
    expect(kv.data.get("tour.teacher")).toBe("1");

    // the same phone after a restart: the teacher's tour stays done, a parent's (same person, other scope) is still to come
    const again = createTour(kv);
    await again.start();
    expect(again.getState().seen).toEqual({ parent: false, student: false, teacher: true, staff: false });

    await again.again("teacher");
    expect(again.getState().seen.teacher).toBe(false);
    expect(kv.data.has("tour.teacher")).toBe(false);
  });

  it("tells listeners, and reads the phone once however often it starts", async () => {
    let reads = 0;
    const base = memoryKv({ "tour.parent": "1" });
    const kv: Kv = { get: (k) => (reads++, base.get(k)), set: base.set };
    const t = createTour(kv);
    let calls = 0;
    t.subscribe(() => calls++);
    await Promise.all([t.start(), t.start()]);
    expect(reads).toBe(TOUR_KINDS.length);
    expect(t.getState().seen.parent).toBe(true);
    await t.done("student");
    expect(calls).toBe(2);
  });

  it("opens even when the phone's storage can't be read", async () => {
    const t = createTour({ get: () => Promise.reject(new Error("blocked")), set: async () => undefined });
    await t.start();
    expect(t.getState()).toMatchObject({ ready: true, seen: { parent: false } });
  });
});

describe("help on each screen", () => {
  it("gives each person the steps for their own screen", () => {
    expect(helpFor("diary", "parent")).toContain("help.diary.seen");
    // students can't mark a post as seen: their diary help leaves it out
    expect(helpFor("diary", "student")).not.toContain("help.diary.seen");
    expect(helpFor("requests", "teacher")?.[0]).toBe("help.requests.teacher.1");
    expect(helpFor("timetable", "teacher")?.[0]).toBe("help.week.1");
    expect(helpFor("fees", "student")).toContain("help.fees.student");
  });

  it("shows no button where there is nothing for this person", () => {
    expect(helpFor("classes", "parent")).toBeNull();
    expect(helpFor("diary", "teacher")).toBeNull();
    expect(helpFor("requests", "student")).toBeNull();
  });

  it("keeps each sheet short", () => {
    for (const t of Object.keys(HELP) as HelpTopic[]) for (const steps of Object.values(HELP[t])) expect(steps.length).toBeLessThanOrEqual(3);
  });
});
