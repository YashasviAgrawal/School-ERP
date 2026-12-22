import type { GuardianRelation, LinkSchool } from "@erp/contracts";
import { parseDob } from "./requests";

export type LinkForm = { school: LinkSchool | null; admissionNo: string; dob: string; relation: GuardianRelation };

/** What is still missing from the form, as a string key; null when it can be sent. */
export function linkProblem(f: LinkForm): "link.needSchool" | "link.needAdmission" | "link.needDob" | null {
  if (!f.school) return "link.needSchool";
  if (!f.admissionNo.trim()) return "link.needAdmission";
  if (!parseDob(f.dob)) return "link.needDob";
  return null;
}

/** The body the API takes, with the date of birth as the school keeps it. */
export function linkBody(f: LinkForm) {
  return { school: f.school!.code, admissionNo: f.admissionNo.trim(), dateOfBirth: parseDob(f.dob)!, relation: f.relation };
}

/** A school as a parent recognises it: "St. Anthony's School, Jaipur". */
export const schoolLine = (s: LinkSchool) => (s.city ? `${s.name}, ${s.city}` : s.name);

/** Search only once a name is long enough to narrow the list. */
export const searchable = (q: string) => q.trim().length >= 3;
