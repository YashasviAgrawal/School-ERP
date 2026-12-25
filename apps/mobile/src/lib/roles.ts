import type { ComponentProps } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";

/** Who signs in to the app, and how (tech plan: Logins, roles and permissions). */
export const ROLES = [
  { key: "parent", title: "Parent", blurb: "Attendance, homework, results and fees for your children", icon: "people", method: "Your phone number and a one-time code sent by SMS." },
  { key: "teacher", title: "Teacher", blurb: "Registers, the daily log, homework and marks", icon: "school", method: "Your phone number with a one-time code, or your password." },
  { key: "student", title: "Student", blurb: "Your timetable, homework and report cards", icon: "book", method: "Your admission number and the password the school gave you." },
  { key: "staff", title: "School staff", blurb: "Front office, accounts and the principal", icon: "briefcase", method: "Your work email or phone number and your password." },
] as const satisfies readonly { key: string; title: string; blurb: string; icon: ComponentProps<typeof Ionicons>["name"]; method: string }[];

export type RoleKey = (typeof ROLES)[number]["key"];
