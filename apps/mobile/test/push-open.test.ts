import { beforeEach, describe, expect, it, vi } from "vitest";

// openPush, with the phone's modules and the session stood in for
const A = "01a28043-0000-7000-8000-00000000000a";
const B = "01a28043-0000-7000-8000-00000000000b";
type State = { status: string; me?: { school: { id: string }; role: { audience: string } } };
const h = vi.hoisted(() => ({
  state: { current: { status: "loading" } as State },
  listeners: new Set<() => void>(),
  push: vi.fn(),
  get: vi.fn(),
  switchTo: vi.fn(),
}));
const signedInAt = (schoolId: string, audience = "parent") => {
  h.state.current = { status: "signed_in", me: { school: { id: schoolId }, role: { audience } } };
  h.listeners.forEach((f) => f());
};

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-constants", () => ({ default: {} }));
vi.mock("expo-device", () => ({ isDevice: false }));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../src/i18n", () => ({ getLocale: () => "en", useLocale: () => "en" }));
vi.mock("../src/lib/brand", () => ({ brand: { schoolCode: null } }));
vi.mock("../src/lib/prefs", () => ({ prefs: { get: vi.fn(), set: vi.fn() } }));
vi.mock("../src/lib/unread", () => ({ refreshUnread: vi.fn() }));
vi.mock("../src/lib/calendar", () => ({
  linkFor: (d?: Record<string, unknown>) => (d?.noticeId ? { pathname: "/notice/[id]", params: { id: d.noticeId } } : null),
}));
vi.mock("../src/lib/api", () => ({
  api: { get: h.get, put: vi.fn(), post: vi.fn() },
  session: {
    getState: () => h.state.current,
    subscribe: (fn: () => void) => {
      h.listeners.add(fn);
      return () => void h.listeners.delete(fn);
    },
    switchTo: h.switchTo,
  },
}));

const { openPush } = await import("../src/lib/push");

const place = (membershipId: string, schoolId: string, audience: string) => ({
  membershipId,
  current: false,
  school: { id: schoolId, name: "S", code: "S", slug: "s", color: null, logoUrl: null },
  role: { id: membershipId, key: null, name: audience, audience, color: "#000" },
});
const notice = { pathname: "/notice/[id]", params: { id: "n1" } };

beforeEach(() => {
  h.push.mockReset();
  h.get.mockReset();
  h.switchTo.mockReset();
  h.listeners.clear();
  h.get.mockResolvedValue([place("m-a", A, "parent"), place("m-b-staff", B, "staff"), place("m-b-parent", B, "parent")]);
  h.switchTo.mockImplementation((id: string) => {
    signedInAt(id === "m-b-staff" ? B : id === "m-b-parent" ? B : A);
    return Promise.resolve();
  });
});

describe("opening a tapped push", () => {
  it("opens this school's notice where the app is", async () => {
    signedInAt(A);
    await openPush({ noticeId: "n1", schoolId: A });
    expect(h.switchTo).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalledWith(notice);
  });

  it("switches to the parent's place at the other school first, then opens it", async () => {
    signedInAt(A);
    await openPush({ noticeId: "n1", schoolId: B });
    expect(h.get).toHaveBeenCalledWith("/auth/memberships", { query: { surface: "app" } });
    expect(h.switchTo).toHaveBeenCalledWith("m-b-parent");
    expect(h.push).toHaveBeenCalledWith(notice);
    expect(h.switchTo.mock.invocationCallOrder[0]).toBeLessThan(h.push.mock.invocationCallOrder[0]!);
  });

  it("waits for the session when the tap opened the app", async () => {
    h.state.current = { status: "loading" };
    const opened = openPush({ noticeId: "n1", schoolId: B });
    await Promise.resolve();
    expect(h.push).not.toHaveBeenCalled();
    signedInAt(A);
    await opened;
    expect(h.switchTo).toHaveBeenCalledWith("m-b-parent");
    expect(h.push).toHaveBeenCalledWith(notice);
  });

  it("stays where it is for a school they no longer have a place at, or when the switch fails", async () => {
    signedInAt(A);
    h.get.mockResolvedValueOnce([place("m-a", A, "parent")]);
    await openPush({ noticeId: "n1", schoolId: B });
    expect(h.switchTo).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();

    h.switchTo.mockRejectedValueOnce(new Error("offline"));
    await openPush({ noticeId: "n1", schoolId: B });
    expect(h.push).not.toHaveBeenCalled();
  });

  it("does nothing once signed out, and opens a push from an older server (no school) as before", async () => {
    h.state.current = { status: "signed_out" };
    await openPush({ noticeId: "n1", schoolId: B });
    expect(h.push).not.toHaveBeenCalled();

    signedInAt(A);
    await openPush({ noticeId: "n1" });
    expect(h.get).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalledWith(notice);
  });
});
