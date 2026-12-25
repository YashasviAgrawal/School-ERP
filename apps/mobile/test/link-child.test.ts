import { describe, expect, it } from "vitest";
import { linkBody, linkProblem, schoolLine, searchable, type LinkForm } from "../src/lib/link-child";

const school = { code: "GREENVALLEY", name: "Green Valley Public School", city: "Udaipur" };
const form = (patch: Partial<LinkForm> = {}): LinkForm => ({ school, admissionNo: " gv-2024-017 ", dob: "19-08-2016", relation: "father", ...patch });

describe("linking a child", () => {
  it("asks for what is missing, in the order of the form", () => {
    expect(linkProblem(form({ school: null, admissionNo: "" }))).toBe("link.needSchool");
    expect(linkProblem(form({ admissionNo: "  " }))).toBe("link.needAdmission");
    expect(linkProblem(form({ dob: "31-02-2016" }))).toBe("link.needDob");
    expect(linkProblem(form({ dob: "2016" }))).toBe("link.needDob");
    expect(linkProblem(form())).toBeNull();
  });

  it("sends the school's code, the trimmed number and the date as the school keeps it", () => {
    expect(linkBody(form({ dob: "19/8/2016" }))).toEqual({ school: "GREENVALLEY", admissionNo: "gv-2024-017", dateOfBirth: "2016-08-19", relation: "father" });
  });

  it("names a school with its city, and searches from three letters", () => {
    expect(schoolLine(school)).toBe("Green Valley Public School, Udaipur");
    expect(schoolLine({ ...school, city: null })).toBe("Green Valley Public School");
    expect(searchable(" gr ")).toBe(false);
    expect(searchable("gre")).toBe(true);
  });
});
