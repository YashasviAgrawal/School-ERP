import { ApiError } from "@erp/api-client";
import type { AttendanceToday, MarkSheetView, Me, PeriodRoll, Register } from "@erp/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  COPY_LIMIT,
  copyAge,
  createCopies,
  createOutbox,
  isFamily,
  type Kv,
  type OutboxItem,
  offlineRegister,
  offlineToday,
  opensOffline,
  registerWithSave,
  rollWithSave,
  sheetWithSave,
  waitsForNetwork,
  worksOffline,
} from "../src/lib/offline-core";
import { createSession, type MeStore, type TokenStore } from "../src/lib/session-core";

const A = "00000000-0000-4000-8000-0000000000b1";
const B = "00000000-0000-4000-8000-0000000000b2";
const S1 = "00000000-0000-4000-8000-000000000101";
const S2 = "00000000-0000-4000-8000-000000000102";
const S3 = "00000000-0000-4000-8000-000000000103";

function memoryKv() {
  const data = new Map<string, string>();
  const kv: Kv & { data: Map<string, string> } = {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => {
      if (v === null) data.delete(k);
      else data.set(k, v);
    },
  };
  return kv;
}

const person = (
  permissions: Record<string, "assigned" | "all">,
  modules = ["attendance", "exams"],
  audience: "staff" | "parent" | "student" = "staff",
): Me => ({
  user: { id: "00000000-0000-4000-8000-000000000001", name: "Sunita Verma", email: null, phone: "+919810000005", hasPassword: true, mustChangePassword: false },
  school: { id: "00000000-0000-4000-8000-0000000000a1", name: "St. Anthony's", code: "STANTHONY", slug: "stanthony", color: null, logoUrl: null },
  membershipId: A,
  role: { id: "00000000-0000-4000-8000-0000000000c1", key: audience === "staff" ? "teacher" : audience, name: "Teacher", audience, color: "#0ea5e9" },
  permissions,
  modules,
  otherMemberships: 0,
  alsoHere: null,
  privacyNeeded: false,
  idleMinutes: 30,
});
const teacher = person({ "attendance.mark": "assigned", "marks.enter": "assigned" });
const parent = person({ "children.view": "assigned" }, ["attendance"], "parent");
const pupil = person({}, ["attendance"], "student");
const frontOffice = person({ "students.view": "all" });

describe("who works offline", () => {
  it("is staff who mark registers or enter marks, where the school's plan has them", () => {
    expect(worksOffline(teacher)).toBe(true);
    expect(worksOffline(person({ "marks.enter": "assigned" }))).toBe(true);
    expect(worksOffline(person({ "attendance.mark": "assigned" }, ["exams"]))).toBe(false);
    expect(worksOffline(parent)).toBe(false);
  });

  it("opens with no signal for them and for families (from what was saved); other staff see the offline screen", () => {
    expect(opensOffline(teacher)).toBe(true);
    expect(opensOffline(parent)).toBe(true);
    expect(opensOffline(pupil)).toBe(true);
    expect([isFamily(parent), isFamily(pupil), isFamily(teacher)]).toEqual([true, true, false]);
    // families look again at what was saved; they don't save registers or marks offline
    expect(worksOffline(pupil)).toBe(false);
    expect(opensOffline(frontOffice)).toBe(false);
  });

  it("waits for the network on no connection, a server down or a session to renew; not on a refusal", () => {
    expect(waitsForNetwork(new ApiError(0, "NETWORK", "Can't reach the server."))).toBe(true);
    expect(waitsForNetwork(new ApiError(503, "UNAVAILABLE", "Down"))).toBe(true);
    expect(waitsForNetwork(new ApiError(401, "UNAUTHENTICATED", "Sign in"))).toBe(true);
    expect(waitsForNetwork(new TypeError("Network request failed"))).toBe(true);
    expect(waitsForNetwork(new ApiError(422, "VALIDATION", "Sunday is not a school day"))).toBe(false);
    expect(waitsForNetwork(new ApiError(403, "FORBIDDEN", "Not yours"))).toBe(false);
    expect(waitsForNetwork(new ApiError(409, "LOCKED", "Locked"))).toBe(false);
  });
});

describe("copies on the phone", () => {
  it("are kept per school and role, and all go on sign-out", async () => {
    const kv = memoryKv();
    const copies = createCopies(kv, () => new Date("2026-12-23T03:30:00Z"));
    await Promise.all([copies.save(A, "register:6A", { n: 1 }), copies.save(A, "/marks/mine", { n: 2 }), copies.save(B, "register:6A", { n: 3 })]);
    expect(await copies.read(A, "register:6A")).toEqual({ savedAt: "2026-12-23T03:30:00.000Z", data: { n: 1 } });
    expect((await copies.read(B, "register:6A"))?.data).toEqual({ n: 3 });
    expect(await copies.read(B, "/marks/mine")).toBeNull();
    // saves at the same moment both land in the index
    expect(JSON.parse(kv.data.get("copies")!)).toHaveLength(3);
    await copies.save(A, "register:6A", { n: 4 });
    expect((await copies.read(A, "register:6A"))?.data).toEqual({ n: 4 });
    expect(JSON.parse(kv.data.get("copies")!)).toHaveLength(3);

    await copies.clear();
    expect([...kv.data.keys()]).toEqual([]);
  });

  it("keep the newest few dozen, dropping the oldest", async () => {
    const kv = memoryKv();
    const copies = createCopies(kv);
    for (let i = 0; i < COPY_LIMIT + 3; i++) await copies.save(A, `p${i}`, i);
    expect(await copies.read(A, "p0")).toBeNull();
    expect(await copies.read(A, "p2")).toBeNull();
    expect((await copies.read(A, "p3"))?.data).toBe(3);
    expect(JSON.parse(kv.data.get("copies")!)).toHaveLength(COPY_LIMIT);
  });

  it("say how old they are", () => {
    const now = new Date("2026-12-23T10:00:00Z");
    expect(copyAge("2026-12-23T09:59:40Z", now)).toEqual({ n: 0, unit: "now" });
    expect(copyAge("2026-12-23T09:35:00Z", now)).toEqual({ n: 25, unit: "minutes" });
    expect(copyAge("2026-12-23T07:00:00Z", now)).toEqual({ n: 3, unit: "hours" });
    expect(copyAge("2026-12-21T10:00:00Z", now)).toEqual({ n: 2, unit: "days" });
  });
});

const reg = (sectionId: string, date: string) => ({
  owner: A,
  path: `/attendance/sections/${sectionId}/${date}`,
  kind: "register" as const,
  title: "6 A",
  date,
});

describe("the outbox", () => {
  it("sends saves oldest first, one per register, and keeps them across a restart", async () => {
    const kv = memoryKv();
    let clock = Date.parse("2026-12-23T03:00:00Z");
    const now = () => new Date((clock += 60_000));
    const sent: { path: string; body: unknown }[] = [];
    const first = createOutbox(
      kv,
      async () => {
        throw new ApiError(0, "NETWORK", "offline");
      },
      now,
    );
    await first.put({ ...reg(S1, "2026-12-23"), body: { marks: [{ studentId: S2, status: "absent" }] } });
    await first.put({ ...reg(S3, "2026-12-23"), body: { marks: [] } });
    // a second save of the first register replaces the first one, and goes to the back
    await first.put({ ...reg(S1, "2026-12-23"), body: { marks: [{ studentId: S2, status: "late" }] } });
    expect(first.mine(A).map((i) => i.path)).toEqual([`/attendance/sections/${S3}/2026-12-23`, `/attendance/sections/${S1}/2026-12-23`]);
    expect(await first.flush(A)).toBe("offline");
    expect(first.mine(A)).toHaveLength(2);

    // the app restarts and the phone is back online
    const second = createOutbox(kv, async (item) => void sent.push({ path: item.path, body: item.body }), now);
    const told = vi.fn();
    second.onSent(told);
    await second.load();
    expect(second.mine(A)).toHaveLength(2);
    expect(await second.flush(A)).toBe("sent");
    expect(sent).toEqual([
      { path: `/attendance/sections/${S3}/2026-12-23`, body: { marks: [] } },
      { path: `/attendance/sections/${S1}/2026-12-23`, body: { marks: [{ studentId: S2, status: "late" }] } },
    ]);
    expect(told).toHaveBeenCalledTimes(2);
    expect(second.mine(A)).toEqual([]);
    expect(kv.data.has("outbox")).toBe(false);
  });

  it("sends a save with the same key every time, across a restart, so the school saves it once", async () => {
    const kv = memoryKv();
    const keys: (string | undefined)[] = [];
    let up = false;
    const send = async (item: OutboxItem) => {
      keys.push(item.key);
      if (!up) throw new ApiError(0, "NETWORK", "offline");
    };
    // the screen's own attempt had a key: the outbox keeps it
    const first = createOutbox(kv, send, undefined, (item) => `k-screen-${item.path.slice(-10)}`);
    await first.put({ ...reg(S1, "2026-12-23"), body: { marks: [] } });
    expect(await first.flush(A)).toBe("offline");
    expect(await first.flush(A)).toBe("offline");
    up = true;
    const second = createOutbox(kv, send);
    expect(await second.flush(A)).toBe("sent");
    expect(keys).toEqual(["k-screen-2026-12-23", "k-screen-2026-12-23", "k-screen-2026-12-23"]);

    // a newer save to the same place is a new save, with its own key
    const box = createOutbox(memoryKv(), send);
    const a1 = await box.put({ ...reg(S1, "2026-12-24"), body: { marks: [] } });
    const a2 = await box.put({ ...reg(S1, "2026-12-24"), body: { marks: [{ studentId: S2, status: "absent" }] } });
    expect(a1.key).toMatch(/^k-[0-9a-f]{32}$/);
    expect(a2.key).toMatch(/^k-[0-9a-f]{32}$/);
    expect(a2.key).not.toBe(a1.key);
  });

  it("keeps a refused save with the school's reason, sends the rest, and can try it again or drop it", async () => {
    const kv = memoryKv();
    let refuse = true;
    const box = createOutbox(kv, async (item) => {
      if (refuse && item.path.endsWith("2026-12-20")) throw new ApiError(422, "VALIDATION", "Sunday is not a school day");
    });
    await box.put({ ...reg(S1, "2026-12-20"), body: { marks: [] } });
    await box.put({ ...reg(S1, "2026-12-23"), body: { marks: [] } });
    expect(await box.flush(A)).toBe("sent");
    expect(box.mine(A)).toMatchObject([{ path: `/attendance/sections/${S1}/2026-12-20`, status: "failed", error: "Sunday is not a school day" }]);
    // a refused save isn't sent again on its own
    expect(await box.flush(A)).toBe("sent");
    expect(box.mine(A)).toHaveLength(1);

    refuse = false;
    await box.retry(A, `/attendance/sections/${S1}/2026-12-20`);
    expect(box.mine(A)[0]).toMatchObject({ status: "waiting", error: null });
    await box.flush(A);
    expect(box.mine(A)).toEqual([]);

    await box.put({ ...reg(S1, "2026-12-24"), body: { marks: [] } });
    await box.drop(A, `/attendance/sections/${S1}/2026-12-24`);
    expect(box.mine(A)).toEqual([]);
  });

  it("sends only the signed-in person's saves", async () => {
    const send = vi.fn(async () => undefined);
    const box = createOutbox(memoryKv(), send);
    await box.put({ ...reg(S1, "2026-12-23"), body: { marks: [] } });
    await box.put({ ...reg(S1, "2026-12-23"), owner: B, body: { marks: [] } });
    await box.flush(B);
    expect(send).toHaveBeenCalledTimes(1);
    expect(box.mine(A)).toHaveLength(1);
    expect(box.mine(B)).toHaveLength(0);
    expect(box.find(A, `/attendance/sections/${S1}/2026-12-23`)?.owner).toBe(A);
    expect(box.find(null, `/attendance/sections/${S1}/2026-12-23`)).toBeNull();
  });

  it("keeps a newer save made while the older one was on its way, and sends it next", async () => {
    let release!: () => void;
    const bodies: unknown[] = [];
    const box = createOutbox(memoryKv(), async (item) => {
      bodies.push(item.body);
      if (bodies.length === 1) await new Promise<void>((r) => (release = r));
    });
    await box.put({ ...reg(S1, "2026-12-23"), body: { v: 1 } });
    const flushing = box.flush(A);
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(await box.flush(A)).toBe("busy");
    await box.put({ ...reg(S1, "2026-12-23"), body: { v: 2 } });
    release();
    expect(await flushing).toBe("sent");
    expect(bodies).toEqual([{ v: 1 }, { v: 2 }]);
    expect(box.mine(A)).toEqual([]);
  });
});

const student = (id: string, name: string, extra: Partial<Register["students"][number]> = {}): Register["students"][number] => ({
  studentId: id,
  name,
  rollNo: 1,
  admissionNo: `A${name.length}`,
  photoUrl: null,
  status: null,
  note: null,
  alerted: false,
  onLeave: null,
  ...extra,
});

const register: Register = {
  section: { id: S1, label: "6 A", classTeacher: "Sunita Verma", periodAttendance: false },
  date: "2026-12-22",
  today: "2026-12-22",
  state: "open",
  reason: null,
  canEdit: true,
  correcting: false,
  marked: { by: "Sunita Verma", at: "2026-12-22T03:40:00Z", changedAt: null },
  counts: { present: 1, absent: 1, late: 0, leave: 1, total: 3 },
  students: [
    student(S1, "Aarav", { status: "present" }),
    student(S2, "Riya", { status: "absent", note: "fever", alerted: true }),
    student(S3, "Kabir", { status: "leave", onLeave: { reason: "wedding" } }),
  ],
};

describe("what the screens show offline", () => {
  it("opens yesterday's register as a blank one for today, and today's as it is", () => {
    expect(offlineRegister(register, "2026-12-22")).toBe(register);
    const blank = offlineRegister(register, "2026-12-23");
    expect(blank).toMatchObject({ date: "2026-12-23", today: "2026-12-23", state: "open", marked: null, counts: { present: 0, absent: 0, late: 0, leave: 0 } });
    expect(blank.students.map((s) => [s.name, s.status, s.note, s.alerted, s.onLeave])).toEqual([
      ["Aarav", null, null, false, null],
      ["Riya", null, null, false, null],
      ["Kabir", null, null, false, null],
    ]);
  });

  it("shows a waiting register save: those listed as saved, everyone else present", () => {
    const r = registerWithSave(register, { marks: [{ studentId: S1, status: "late", note: "bus" }] });
    expect(r.students.map((s) => [s.name, s.status, s.note])).toEqual([
      ["Aarav", "late", "bus"],
      ["Riya", "present", null],
      ["Kabir", "present", null],
    ]);
  });

  it("shows a waiting period roll and mark sheet as saved", () => {
    const roll = {
      students: [
        { studentId: S1, status: null },
        { studentId: S2, status: "present" },
      ],
    } as unknown as PeriodRoll;
    expect(rollWithSave(roll, { marks: [{ studentId: S2, status: "absent" }] }).students.map((s) => s.status)).toEqual(["present", "absent"]);

    const sheet = {
      rows: [
        { student: { id: S1 }, value: 40, flag: null },
        { student: { id: S2 }, value: null, flag: null },
        { student: { id: S3 }, value: 12, flag: null },
      ],
    } as unknown as MarkSheetView;
    const shown = sheetWithSave(sheet, {
      submit: true,
      marks: [
        { studentId: S1, value: 42, flag: null },
        { studentId: S2, value: null, flag: "absent" },
      ],
    });
    expect(shown.rows.map((r) => [r.value, r.flag])).toEqual([
      [42, null],
      [null, "absent"],
      [12, null],
    ]);
  });

  it("makes today's registers from an older copy: the same sections, none marked", () => {
    const copy = {
      date: "2026-12-22",
      today: "2026-12-22",
      sections: [
        {
          section: { id: S1, label: "6 A" },
          classTeacher: "Sunita Verma",
          state: "closed",
          reason: "Holiday",
          marked: true,
          markedAt: "2026-12-22T03:40:00Z",
          markedBy: "Sunita Verma",
          counts: { present: 30, absent: 2, late: 1, leave: 0 },
          canMark: true,
          periods: { taken: 3, total: 8 },
        },
      ],
      totals: { present: 30, absent: 2, late: 1, leave: 0, sections: 1, marked: 1, open: 0 },
      absentees: [{ studentId: S2 }],
      missed: [],
    } as unknown as AttendanceToday;
    expect(offlineToday(copy, "2026-12-22")).toBe(copy);
    const today = offlineToday(copy, "2026-12-23");
    expect(today.sections[0]).toMatchObject({ state: "open", reason: null, marked: false, markedAt: null, canMark: true, periods: { taken: 0, total: 8 } });
    expect(today.totals).toMatchObject({ present: 0, absent: 0, marked: 0, open: 1, sections: 1 });
    expect(today.absentees).toEqual([]);
  });
});

/* ------------------------------------------------- opening the app offline */

function tokenStore(initial: string | null): TokenStore {
  let value = initial;
  return {
    get: async () => value,
    set: async (v) => {
      value = v;
    },
  };
}
function meStore(initial: Me | null = null) {
  let value = initial;
  const s: MeStore & { value: () => Me | null } = {
    get: async () => value,
    set: async (v) => {
      value = v;
    },
    value: () => value,
  };
  return s;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const tokens = (n: number) => ({
  accessToken: `access-${n}`,
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshToken: `school.row.refresh-${n}`,
});

describe("opening the app with no signal", () => {
  const make = (saved: MeStore, fetch: typeof globalThis.fetch) =>
    createSession({
      baseUrl: "http://api.test",
      transport: "body",
      store: tokenStore("school.row.refresh-0"),
      saved,
      keepsOffline: opensOffline,
      fetch,
      sleep: async () => {},
    });

  it("opens a teacher's app from the copy kept at the last sign-in, then picks up the server when it's back", async () => {
    let up = false;
    const fetch = vi.fn(async () => {
      if (!up) throw new TypeError("Network request failed");
      return json(200, { tokens: tokens(1), me: { ...teacher, user: { ...teacher.user, name: "Sunita V." } } });
    }) as unknown as typeof globalThis.fetch;
    const saved = meStore(teacher);
    const s = make(saved, fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "signed_in", me: teacher, offline: true });
    expect(await s.reconnect()).toBe(false);
    expect(s.getState()).toMatchObject({ offline: true });

    up = true;
    expect(await s.reconnect()).toBe(true);
    expect(s.getState()).toMatchObject({ status: "signed_in", me: { user: { name: "Sunita V." } } });
    expect((s.getState() as { offline?: boolean }).offline).toBeUndefined();
    // the copy follows the fresh details
    await vi.waitFor(() => expect(saved.value()?.user.name).toBe("Sunita V."));
  });

  it("opens a parent's app from the copy as well", async () => {
    const saved = meStore();
    const online = make(saved, (async () => json(200, { tokens: tokens(1), me: parent })) as unknown as typeof globalThis.fetch);
    await online.start();
    expect(online.getState().status).toBe("signed_in");
    await vi.waitFor(() => expect(saved.value()?.role.audience).toBe("parent"));

    const off = make(saved, (async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof globalThis.fetch);
    await off.start();
    expect(off.getState()).toEqual({ status: "signed_in", me: parent, offline: true });
  });

  it("keeps no copy for staff who neither mark registers nor enter marks: they see the offline screen", async () => {
    const saved = meStore();
    const online = make(saved, (async () => json(200, { tokens: tokens(1), me: frontOffice })) as unknown as typeof globalThis.fetch);
    await online.start();
    expect(online.getState().status).toBe("signed_in");
    await vi.waitFor(() => expect(saved.value()).toBeNull());

    // even a copy left from before isn't used for someone who doesn't open offline
    const off = make(meStore(frontOffice), (async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof globalThis.fetch);
    await off.start();
    expect(off.getState()).toEqual({ status: "offline" });
  });

  it("drops the copy when the server ends the session", async () => {
    const saved = meStore(teacher);
    const s = make(saved, (async () => json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in again" } })) as unknown as typeof globalThis.fetch);
    await s.start();
    expect(s.getState()).toEqual({ status: "signed_out" });
    expect(saved.value()).toBeNull();
  });
});
