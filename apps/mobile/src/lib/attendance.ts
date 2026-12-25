import type { AttendanceStatus } from "@erp/contracts";
import type { Key } from "../i18n";
import type { Theme } from "../theme";

/** Each mark's words and colours, the same on the register, the calendar and the home cards. */
export const STATUS_KEY: Record<AttendanceStatus, Key> = { present: "att.present", absent: "att.absent", late: "att.late", leave: "att.leave" };
export const STATUS_LETTER: Record<AttendanceStatus, Key> = { present: "att.p", absent: "att.a", late: "att.l", leave: "att.lv" };
export const STATUSES: AttendanceStatus[] = ["present", "absent", "late", "leave"];

export function statusColor(c: Theme["c"], s: AttendanceStatus) {
  return s === "present" ? c.success : s === "absent" ? c.danger : s === "late" ? c.warning : c.info;
}

export function statusSoft(c: Theme["c"], s: AttendanceStatus) {
  return s === "present" ? c.successSoft : s === "absent" ? c.dangerSoft : s === "late" ? c.warningSoft : c.infoSoft;
}
