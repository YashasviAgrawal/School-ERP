import { ApiError, newIdempotencyKey } from "@erp/api-client";
import type { AttendanceToday, MarkSheetView, Me, PeriodRoll, Register, SavePeriodRoll, SaveRegister } from "@erp/contracts";

/**
 * The design: "attendance and marks entry work offline". Without React, so it
 * can be tested: copies of what the phone last loaded (to open a register or
 * a mark sheet with no signal), and an outbox of saves that couldn't reach
 * the school yet, sent in order when the phone is back online.
 */

/** Text kept on the device (AsyncStorage on a phone, localStorage in a browser). */
export type Kv = { get(key: string): Promise<string | null>; set(key: string, value: string | null): Promise<void> };

/** Who saves with no internet (registers, marks): staff who mark registers or enter marks. */
export function worksOffline(me: Me) {
  const registers = me.modules.includes("attendance") && Boolean(me.permissions["attendance.mark"]);
  const marks = me.modules.includes("exams") && Boolean(me.permissions["marks.enter"]);
  return registers || marks;
}

/** A parent or a student: everything they see is their own child's, so the screens they load are kept on the phone. */
export const isFamily = (me: Me) => me.role.audience === "parent" || me.role.audience === "student";

/**
 * Who may open the app with no internet, from what was saved on the phone:
 * staff who save offline, and families (to look again at the diary, attendance,
 * results or fees on a weak signal). Other staff see the offline screen.
 */
export function opensOffline(me: Me) {
  return worksOffline(me) || isFamily(me);
}

/** A save that failed because the phone is offline (or the server is down for a moment): try again later. */
export function waitsForNetwork(e: unknown) {
  if (!(e instanceof ApiError)) return true;
  return e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
}

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- copies */

export type Copy<T> = { savedAt: string; data: T };

/** The most copies a phone keeps; the oldest go first. */
export const COPY_LIMIT = 60;

/**
 * Copies of what this person last loaded, per school and role (a switch never
 * shows another membership's copy). One index lists them so sign-out can
 * remove every one.
 */
export function createCopies(kv: Kv, now = () => new Date()) {
  const INDEX = "copies";
  const keyOf = (owner: string, name: string) => `copy:${owner}:${name}`;
  // index writes one at a time, so two saves at once can't drop each other's key
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>) => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };

  return {
    save(owner: string, name: string, data: unknown) {
      return serial(async () => {
        const key = keyOf(owner, name);
        await kv.set(key, JSON.stringify({ savedAt: now().toISOString(), data } satisfies Copy<unknown>));
        const index = (parse<string[]>(await kv.get(INDEX)) ?? []).filter((k) => k !== key);
        index.push(key);
        for (const old of index.splice(0, Math.max(0, index.length - COPY_LIMIT))) await kv.set(old, null);
        await kv.set(INDEX, JSON.stringify(index));
      });
    },
    async read<T>(owner: string, name: string): Promise<Copy<T> | null> {
      const c = parse<Copy<T>>(await kv.get(keyOf(owner, name)));
      return c && typeof c.savedAt === "string" ? c : null;
    },
    /** On sign-out: nothing this person loaded stays on the phone. */
    clear() {
      return serial(async () => {
        for (const key of parse<string[]>(await kv.get(INDEX)) ?? []) await kv.set(key, null);
        await kv.set(INDEX, null);
      });
    },
  };
}

export type Copies = ReturnType<typeof createCopies>;

/* ---------------------------------------------------------------- outbox */

export type OutboxKind = "register" | "roll" | "marks";

export type OutboxItem = {
  /** the membership that saved it: only that school and role sends it */
  owner: string;
  /** the path saved to; a newer save to the same path replaces the older one */
  path: string;
  kind: OutboxKind;
  body: unknown;
  /** what it is, for the list: "6 A", "Mathematics · Half-yearly · 6 A" */
  title: string;
  /** the register's date, or null */
  date: string | null;
  savedAt: string;
  status: "waiting" | "failed";
  /** why the school refused it */
  error: string | null;
  /** its Idempotency-Key, kept across launches: however often it is sent, the school saves it once */
  key?: string;
};

export type OutboxState = { ready: boolean; items: OutboxItem[]; sending: boolean };
export type FlushResult = "sent" | "offline" | "busy";

/**
 * Saves made with no signal. Each is sent as it was saved (a register replaces
 * the day's marks, a mark sheet its boxes), oldest first; a refusal (the day
 * was closed, the sheet locked) is kept with the school's reason until the
 * teacher looks at it.
 */
export function createOutbox(
  kv: Kv,
  send: (item: OutboxItem) => Promise<unknown>,
  now = () => new Date(),
  /** the key a save is sent with: the one the screen's own attempt used, when it had one */
  keyOf: (item: Pick<OutboxItem, "path" | "body">) => string = () => newIdempotencyKey(),
) {
  const KEY = "outbox";
  let state: OutboxState = { ready: false, items: [], sending: false };
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const sentListeners = new Set<(item: OutboxItem) => void>();

  function set(patch: Partial<OutboxState>) {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }
  const persist = () => kv.set(KEY, state.items.length ? JSON.stringify(state.items) : null);
  const same = (a: Pick<OutboxItem, "owner" | "path">, b: Pick<OutboxItem, "owner" | "path">) => a.owner === b.owner && a.path === b.path;

  function load() {
    loading ??= (async () => {
      const items = parse<OutboxItem[]>(await kv.get(KEY).catch(() => null));
      set({ ready: true, items: Array.isArray(items) ? items : [] });
    })();
    return loading;
  }

  return {
    load,
    getState: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** Told each time a save reaches the school (the screen showing it reloads). */
    onSent(fn: (item: OutboxItem) => void) {
      sentListeners.add(fn);
      return () => void sentListeners.delete(fn);
    },
    /** This person's saves still on the phone, oldest first. */
    mine: (owner: string | null | undefined) => (owner ? state.items.filter((i) => i.owner === owner) : []),
    find: (owner: string | null | undefined, path: string) => (owner ? (state.items.find((i) => same(i, { owner, path })) ?? null) : null),

    async put(item: Omit<OutboxItem, "savedAt" | "status" | "error" | "key">) {
      await load();
      const next: OutboxItem = { ...item, savedAt: now().toISOString(), status: "waiting", error: null, key: keyOf(item) };
      set({ items: [...state.items.filter((i) => !same(i, item)), next] });
      await persist();
      return next;
    },

    async drop(owner: string, path: string) {
      await load();
      set({ items: state.items.filter((i) => !same(i, { owner, path })) });
      await persist();
    },

    /** Send this person's waiting saves, oldest first. Stops at the first one the network can't carry. */
    async flush(owner: string): Promise<FlushResult> {
      await load();
      if (state.sending) return "busy";
      set({ sending: true });
      const tried = new Set<string>();
      try {
        for (;;) {
          const item = state.items.find((i) => i.owner === owner && i.status === "waiting" && !tried.has(`${i.path}@${i.savedAt}`));
          if (!item) return "sent";
          tried.add(`${item.path}@${item.savedAt}`);
          try {
            await send(item);
            // a newer save to the same place while this one was on its way stays to be sent next
            set({ items: state.items.filter((i) => !(same(i, item) && i.savedAt === item.savedAt)) });
            await persist();
            for (const fn of sentListeners) fn(item);
          } catch (e) {
            if (waitsForNetwork(e)) return "offline";
            const error = e instanceof ApiError ? e.message : "The school couldn't save this.";
            set({ items: state.items.map((i) => (same(i, item) && i.savedAt === item.savedAt ? { ...i, status: "failed" as const, error } : i)) });
            await persist();
          }
        }
      } finally {
        set({ sending: false });
      }
    },

    /** A refused save, tried again as it is (after the office reopened the day, say). */
    async retry(owner: string, path: string) {
      await load();
      set({ items: state.items.map((i) => (same(i, { owner, path }) ? { ...i, status: "waiting" as const, error: null } : i)) });
      await persist();
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;

/* ------------------------------------------------------- what the screens show */

/**
 * The register to open with no signal: the saved copy when it is today's;
 * otherwise that section's last register, blank, for today (the class is the
 * same; the school checks the day when the save arrives).
 */
export function offlineRegister(copy: Register, today: string): Register {
  if (copy.date === today) return copy;
  return {
    ...copy,
    date: today,
    today,
    state: "open",
    reason: null,
    correcting: false,
    marked: null,
    counts: { ...copy.counts, present: 0, absent: 0, late: 0, leave: 0 },
    students: copy.students.map((s) => ({ ...s, status: null, note: null, alerted: false, onLeave: null })),
  };
}

/** Today's registers with no signal: the saved copy when it is today's, else the same sections, none marked yet. */
export function offlineToday(copy: AttendanceToday, today: string): AttendanceToday {
  if (copy.date === today) return copy;
  const zero = { present: 0, absent: 0, late: 0, leave: 0 };
  return {
    ...copy,
    date: today,
    today,
    sections: copy.sections.map((s) => ({
      ...s,
      state: "open" as const,
      reason: null,
      marked: false,
      markedAt: null,
      markedBy: null,
      counts: { ...s.counts, ...zero },
      periods: s.periods ? { taken: 0, total: s.periods.total } : null,
    })),
    totals: { ...copy.totals, ...zero, marked: 0, open: copy.sections.length },
    absentees: [],
    missed: [],
  };
}

/** A register with a save waiting on the phone: the marks as saved (everyone not listed present). */
export function registerWithSave(r: Register, body: SaveRegister): Register {
  const saved = new Map((body.marks ?? []).map((m) => [m.studentId, m]));
  return {
    ...r,
    students: r.students.map((s) => {
      const m = saved.get(s.studentId);
      return { ...s, status: m ? m.status : "present", note: m?.note ?? null, onLeave: m ? s.onLeave : null };
    }),
  };
}

/** A period's roll with a save waiting on the phone: the marks as saved (everyone not listed there). */
export function rollWithSave(r: PeriodRoll, body: SavePeriodRoll): PeriodRoll {
  const saved = new Map(body.marks.map((m) => [m.studentId, m.status]));
  return { ...r, students: r.students.map((s) => ({ ...s, status: saved.get(s.studentId) ?? "present" })) };
}

/** What a mark sheet save sends: each box that reads as a mark, and whether it goes for checking. */
export type SheetSave = { marks: { studentId: string; value: number | null; flag: MarkSheetView["rows"][number]["flag"] }[]; submit: boolean };

/** A mark sheet with a save waiting on the phone: the boxes as saved. */
export function sheetWithSave(v: MarkSheetView, body: SheetSave): MarkSheetView {
  const saved = new Map(body.marks.map((m) => [m.studentId, m]));
  return {
    ...v,
    rows: v.rows.map((r) => {
      const m = saved.get(r.student.id);
      return m ? { ...r, value: m.value, flag: m.flag } : r;
    }),
  };
}

/** How old a copy is, in words for the note above it. */
export function copyAge(savedAt: string, now: Date) {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(savedAt).getTime()) / 60000));
  if (minutes < 1) return { n: 0, unit: "now" as const };
  if (minutes < 60) return { n: minutes, unit: "minutes" as const };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { n: hours, unit: "hours" as const };
  return { n: Math.round(hours / 24), unit: "days" as const };
}
