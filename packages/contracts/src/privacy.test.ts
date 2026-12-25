import { describe, expect, it } from "vitest";
import { NewDataRequest, PrivacyContact, contactLine, privacyNotice } from "./privacy";

describe("privacy notice", () => {
  it("has the same sections in English and Hindi, each naming the school or the contact where it should", () => {
    const en = privacyNotice("St. Anthony's", null, "en");
    const hi = privacyNotice("St. Anthony's", null, "hi");
    expect(hi).toHaveLength(en.length);
    expect(en[0]!.body).toContain("St. Anthony's");
    expect(hi[0]!.body).toContain("St. Anthony's");
    expect(en.at(-1)!.body).toContain("the school office");
    expect(hi.at(-1)!.body).toContain("स्कूल ऑफ़िस");
    for (const [i, s] of hi.entries()) {
      expect(s.heading).not.toBe(en[i]!.heading);
      expect(s.body).not.toBe(en[i]!.body);
    }
  });

  it("names the school's contact with their phone and email", () => {
    const c = PrivacyContact.parse({ name: "Mrs. Rao, the office", phone: "98290 12345", email: "office@school.in" });
    expect(contactLine(c)).toBe("Mrs. Rao, the office (+919829012345, office@school.in)");
    expect(contactLine(PrivacyContact.parse({ name: "The principal", phone: "", email: "" }))).toBe("The principal");
    expect(privacyNotice("X", c, "hi").at(-1)!.body).toContain("Mrs. Rao, the office (+919829012345, office@school.in)");
  });

  it("asks what to correct", () => {
    const id = "01a2979d-fd1e-756e-9c21-587b6cfb72e4";
    expect(NewDataRequest.safeParse({ studentId: id, kind: "correct" }).success).toBe(false);
    expect(NewDataRequest.safeParse({ studentId: id, kind: "correct", details: "Date of birth is wrong" }).success).toBe(true);
    expect(NewDataRequest.safeParse({ studentId: id, kind: "copy" }).success).toBe(true);
  });
});
