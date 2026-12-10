import { and, eq } from "drizzle-orm";
import type { Tx } from "@/server/db/client";
import { schoolSettings } from "./schema";

/** Typed school settings with defaults. Modules read these; admins change them in Settings. */
export const SETTING_DEFAULTS = {
  "attendance.teacherCanEditUntil": "end_of_day" as "end_of_day" | "never",
  /** students below this attendance % show up as defaulters */
  "attendance.defaulterBelow": 75 as number,
  /** weekly days off; holidays come from the calendar */
  "calendar.weeklyOff": "sun" as "sun" | "sun_2_4_sat" | "sun_sat",
  "marks.testResultsPublishedBy": "teacher" as "teacher" | "admin",
  "marks.verifyStep": false as boolean,
  "marks.verifyBy": "class_teacher" as "class_teacher" | "exam_coordinator",
  "marks.reportCardTemplate": "cbse" as "cbse" | "icse" | "state" | "simple",
  "privacy.hideGuardianContactsFromTeachers": false as boolean,
  "requests.reminderAfterHours": 48 as number,
  "diary.digestTime": "18:00" as string,
  "diary.seenAcknowledgement": true as boolean,
  "family.leaverAccessDays": 365 as number,
  "auth.studentLogin": false as boolean,
  /** the youngest wing whose students may have a login (doc: "Student (optional, senior classes)") */
  "auth.studentLoginFrom": "secondary" as "all" | "middle" | "secondary" | "senior_secondary",
  "announcements.smsForUrgent": false as boolean,
  "rollover.rollNumberRule": "alphabetical" as "alphabetical" | "previous",
  "branding.logoKey": "" as string,
  /** receipt numbers start with this (empty: the school code), then the session and a running number */
  "fees.receiptPrefix": "" as string,
  "fees.lateFine": { mode: "none", amount: 0, graceDays: 0, max: 0 } as { mode: "none" | "flat" | "per_day"; amount: number; graceDays: number; max: number },
  /** parents get a reminder this many days before an instalment is due (0: none) */
  "fees.reminderDaysBefore": 3 as number,
  /** and one the day after it falls overdue */
  "fees.overdueReminder": true as boolean,
} satisfies Record<string, unknown>;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type SettingValue<K extends SettingKey> = (typeof SETTING_DEFAULTS)[K];
export type SchoolSettings = { [K in SettingKey]: SettingValue<K> };

export async function getSettings(tx: Tx, schoolId: string): Promise<SchoolSettings> {
  const rows = await tx.select().from(schoolSettings).where(eq(schoolSettings.schoolId, schoolId));
  const out = { ...SETTING_DEFAULTS } as Record<string, unknown>;
  for (const r of rows) if (r.key in out) out[r.key] = r.value;
  return out as SchoolSettings;
}

export async function getSetting<K extends SettingKey>(tx: Tx, schoolId: string, key: K): Promise<SettingValue<K>> {
  const [row] = await tx
    .select()
    .from(schoolSettings)
    .where(and(eq(schoolSettings.schoolId, schoolId), eq(schoolSettings.key, key)));
  return (row?.value as SettingValue<K>) ?? SETTING_DEFAULTS[key];
}

export async function setSetting<K extends SettingKey>(tx: Tx, schoolId: string, key: K, value: SettingValue<K>) {
  await tx
    .insert(schoolSettings)
    .values({ schoolId, key, value })
    .onConflictDoUpdate({ target: [schoolSettings.schoolId, schoolSettings.key], set: { value } });
}
