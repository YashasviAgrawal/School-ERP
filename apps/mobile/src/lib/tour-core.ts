import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import type { Key } from "../i18n/strings";
import type { HomeKind } from "./home-features";
import type { Kv } from "./offline-core";

type IconName = ComponentProps<typeof Ionicons>["name"];

export type TourStep = { icon: IconName; title: Key; body: Key; points: { icon: IconName; text: Key }[] };

/**
 * The three-screen tour on first launch, one for each kind of person: what
 * Home holds, where the next most used things are, and how to reach the
 * school. Words only from the app's own labels, so the tour matches the screens.
 */
export const TOUR: Record<HomeKind, TourStep[]> = {
  parent: [
    {
      icon: "home",
      title: "tour.parent.1.title",
      body: "tour.parent.1.body",
      points: [
        { icon: "people-outline", text: "tour.parent.1.a" },
        { icon: "checkmark-circle-outline", text: "tour.parent.1.b" },
      ],
    },
    {
      icon: "book",
      title: "tour.parent.2.title",
      body: "tour.parent.2.body",
      points: [
        { icon: "book-outline", text: "tour.parent.2.a" },
        { icon: "ribbon-outline", text: "tour.parent.2.b" },
      ],
    },
    {
      icon: "chatbox-ellipses",
      title: "tour.parent.3.title",
      body: "tour.parent.3.body",
      points: [
        { icon: "calendar-outline", text: "tour.parent.3.a" },
        { icon: "notifications-outline", text: "tour.parent.3.b" },
      ],
    },
  ],
  student: [
    {
      icon: "home",
      title: "tour.student.1.title",
      body: "tour.student.1.body",
      points: [
        { icon: "checkmark-circle-outline", text: "tour.student.1.a" },
        { icon: "time-outline", text: "tour.student.1.b" },
      ],
    },
    {
      icon: "book",
      title: "tour.student.2.title",
      body: "tour.student.2.body",
      points: [{ icon: "book-outline", text: "tour.student.2.a" }],
    },
    {
      icon: "ribbon",
      title: "tour.student.3.title",
      body: "tour.student.3.body",
      points: [{ icon: "document-text-outline", text: "tour.student.3.a" }],
    },
  ],
  teacher: [
    {
      icon: "home",
      title: "tour.teacher.1.title",
      body: "tour.teacher.1.body",
      points: [
        { icon: "clipboard-outline", text: "tour.teacher.1.a" },
        { icon: "time-outline", text: "tour.teacher.1.b" },
      ],
    },
    {
      icon: "checkmark-done",
      title: "tour.teacher.2.title",
      body: "tour.teacher.2.body",
      points: [
        { icon: "hand-left-outline", text: "tour.teacher.2.a" },
        { icon: "cloud-offline-outline", text: "tour.teacher.2.b" },
      ],
    },
    {
      icon: "create",
      title: "tour.teacher.3.title",
      body: "tour.teacher.3.body",
      points: [
        { icon: "book-outline", text: "tour.teacher.3.a" },
        { icon: "megaphone-outline", text: "tour.teacher.3.b" },
      ],
    },
  ],
  staff: [
    {
      icon: "home",
      title: "tour.staff.1.title",
      body: "tour.staff.1.body",
      points: [{ icon: "megaphone-outline", text: "tour.staff.1.a" }],
    },
    {
      icon: "chatbox-ellipses",
      title: "tour.staff.2.title",
      body: "tour.staff.2.body",
      points: [{ icon: "notifications-outline", text: "tour.staff.2.a" }],
    },
    {
      icon: "desktop",
      title: "tour.staff.3.title",
      body: "tour.staff.3.body",
      points: [{ icon: "grid-outline", text: "tour.staff.3.a" }],
    },
  ],
};

export type HelpTopic = "home" | "diary" | "results" | "requests" | "classes" | "timetable" | "notices" | "inbox" | "attendance" | "fees" | "calendar";

/**
 * The short help behind the button on each main screen: two or three steps,
 * for the kind of person looking (a teacher's Requests is not a parent's).
 * A topic with nothing for this kind shows no button.
 */
export const HELP: Record<HelpTopic, Partial<Record<HomeKind, Key[]>>> = {
  home: {
    parent: ["help.home.parent.1", "help.home.parent.2", "help.home.parent.3"],
    student: ["help.home.student.1", "help.home.student.2"],
    teacher: ["help.home.teacher.1", "help.home.teacher.2", "help.home.teacher.3"],
    staff: ["help.home.staff.1", "help.home.staff.2"],
  },
  diary: {
    parent: ["help.diary.1", "help.diary.seen", "help.diary.3"],
    student: ["help.diary.1", "help.diary.3"],
  },
  results: {
    parent: ["help.results.1", "help.results.2", "help.results.3"],
    student: ["help.results.1", "help.results.2", "help.results.3"],
  },
  requests: {
    parent: ["help.requests.parent.1", "help.requests.parent.2", "help.requests.parent.3"],
    teacher: ["help.requests.teacher.1", "help.requests.teacher.2", "help.requests.teacher.3"],
    staff: ["help.requests.staff.1", "help.requests.staff.2"],
  },
  classes: {
    teacher: ["help.classes.1", "help.classes.2", "help.classes.3"],
  },
  // the family's timetable, and the teacher's week
  timetable: {
    parent: ["help.timetable.1", "help.timetable.2"],
    student: ["help.timetable.1", "help.timetable.2"],
    teacher: ["help.week.1", "help.week.2"],
  },
  notices: {
    parent: ["help.notices.1", "help.notices.2"],
    student: ["help.notices.1", "help.notices.2"],
    teacher: ["help.notices.1", "help.notices.2", "help.notices.sent"],
    staff: ["help.notices.1", "help.notices.2", "help.notices.sent"],
  },
  inbox: {
    parent: ["help.inbox.1", "help.inbox.2"],
    student: ["help.inbox.1", "help.inbox.2"],
    teacher: ["help.inbox.1", "help.inbox.2"],
    staff: ["help.inbox.1", "help.inbox.2"],
  },
  attendance: {
    parent: ["help.attendance.1", "help.attendance.2"],
    student: ["help.attendance.1", "help.attendance.2"],
  },
  fees: {
    parent: ["help.fees.1", "help.fees.2", "help.fees.3"],
    student: ["help.fees.1", "help.fees.student"],
  },
  calendar: {
    parent: ["help.calendar.1", "help.calendar.2"],
    student: ["help.calendar.1", "help.calendar.2"],
    teacher: ["help.calendar.1", "help.calendar.2"],
    staff: ["help.calendar.1", "help.calendar.2"],
  },
};

/** The steps for this screen and person, or null for no help button. */
export function helpFor(topic: HelpTopic, kind: HomeKind): Key[] | null {
  const steps = HELP[topic][kind];
  return steps && steps.length > 0 ? steps : null;
}

export const TOUR_KINDS: HomeKind[] = ["parent", "student", "teacher", "staff"];
const tourKey = (kind: HomeKind) => `tour.${kind}`;

export type TourState = { ready: boolean; seen: Record<HomeKind, boolean> };

/**
 * Which tours this phone has shown: once for each kind of person, so a
 * teacher who is also a parent sees the parent tour the first time they
 * switch. "Show the tour again" (More, and each help sheet) clears it.
 */
export function createTour(kv: Kv) {
  let state: TourState = { ready: false, seen: { parent: false, student: false, teacher: false, staff: false } };
  const listeners = new Set<() => void>();
  const set = (next: Partial<TourState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  let starting: Promise<void> | null = null;
  return {
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Read the phone's record once; until then the app shows nothing in the tour's place. */
    start() {
      starting ??= Promise.all(TOUR_KINDS.map((k) => kv.get(tourKey(k)).catch(() => null))).then((vals) => {
        const seen = { ...state.seen };
        TOUR_KINDS.forEach((k, i) => (seen[k] = vals[i] === "1"));
        set({ ready: true, seen });
      });
      return starting;
    },
    /** Finished or skipped: not again for this kind of person on this phone. */
    async done(kind: HomeKind) {
      set({ seen: { ...state.seen, [kind]: true } });
      await kv.set(tourKey(kind), "1");
    },
    /** Show it again now. */
    async again(kind: HomeKind) {
      set({ seen: { ...state.seen, [kind]: false } });
      await kv.set(tourKey(kind), null);
    },
  };
}

export type Tour = ReturnType<typeof createTour>;
