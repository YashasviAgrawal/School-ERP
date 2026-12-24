import type { MembershipOption } from "@erp/contracts";
import { describe, expect, it } from "vitest";
import { placeFor, schoolOf } from "../src/lib/push-target";

const A = "01a28043-0000-7000-8000-00000000000a";
const B = "01a28043-0000-7000-8000-00000000000b";
const place = (membershipId: string, schoolId: string, audience: "parent" | "staff" | "student", current = false): MembershipOption => ({
  membershipId,
  current,
  school: { id: schoolId, name: schoolId === A ? "School A" : "School B", code: "X", slug: "x", color: null, logoUrl: null },
  role: { id: membershipId, key: null, name: audience, audience, color: "#000" },
});

describe("a tapped push from another school", () => {
  const places = [place("m-a-parent", A, "parent", true), place("m-b-teacher", B, "staff"), place("m-b-parent", B, "parent")];
  const parentAtA = { school: { id: A }, role: { audience: "parent" } };

  it("switches to the same kind of place at that school", () => {
    expect(placeFor(places, B, parentAtA)).toBe("m-b-parent");
    expect(placeFor(places, B, { school: { id: A }, role: { audience: "staff" } })).toBe("m-b-teacher");
  });

  it("takes any place there when there is none of the same kind", () => {
    expect(placeFor([place("m-a", A, "parent", true), place("m-b", B, "staff")], B, parentAtA)).toBe("m-b");
  });

  it("stays put for this school's push, one naming no school, no one signed in, or a school they have left", () => {
    expect(placeFor(places, A, parentAtA)).toBeNull();
    expect(placeFor(places, undefined, parentAtA)).toBeNull();
    expect(placeFor(places, B, null)).toBeNull();
    expect(placeFor([place("m-a", A, "parent", true)], B, parentAtA)).toBeNull();
  });

  it("reads the school from the push's data", () => {
    expect(schoolOf({ schoolId: B, noticeId: "n" })).toBe(B);
    expect(schoolOf({ schoolId: "" })).toBeUndefined();
    expect(schoolOf({ schoolId: 4 })).toBeUndefined();
    expect(schoolOf(undefined)).toBeUndefined();
  });
});
