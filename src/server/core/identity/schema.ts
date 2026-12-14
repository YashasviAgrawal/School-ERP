import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "@/server/db/columns";
import { appClients, schools } from "@/server/core/platform/schema";

/** One row per person, keyed by mobile number. Belongs to no school. */
export const users = pgTable("users", {
  id: id(),
  mobile: text().unique(),
  email: text().unique(),
  name: text().notNull(),
  passwordHash: text(),
  photoUrl: text(),
  preferredLanguage: text({ enum: ["en", "hi"] }).notNull().default("en"),
  status: text({ enum: ["active", "disabled"] }).notNull().default("active"),
  mobileVerifiedAt: timestamp({ withTimezone: true }),
  /** the privacy notice a parent acknowledged (version) and when (doc: DPDP, first login) */
  privacyAcceptedAt: timestamp({ withTimezone: true }),
  privacyNoticeVersion: text(),
  /** the apps whose first-launch tour this person has finished or skipped (doc: "a three-screen tour on first launch") */
  toursSeen: text({ enum: ["teacher", "family"] }).array().notNull().default([]),
  lastLoginAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A device / browser that holds a refresh token. Used for push and "sign out one device". */
export const devices = pgTable("devices", {
  id: id(),
  userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
  clientId: text().notNull().references(() => appClients.id),
  label: text(),
  /**
   * Alerts on this phone (doc: "Delivered as a push notification"): a web-push subscription
   * from the installed app (`web`: the push service's address and the browser's keys) or a
   * native app's FCM token (`fcm`). Cleared when the push service says it has expired.
   */
  pushKind: text({ enum: ["web", "fcm"] }),
  pushToken: text(),
  pushKeys: jsonb().$type<{ p256dh: string; auth: string }>(),
  pushSetAt: timestamp({ withTimezone: true }),
  /** last use of the app on this device; a device with a PIN locks after a while away (doc: "4-digit app PIN ... after the first login") */
  lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  /** the app PIN, hashed with this device's id; it unlocks this device only */
  pinHash: text(),
  pinSetAt: timestamp({ withTimezone: true }),
  pinFailures: integer().notNull().default(0),
  /** "Not now" on the offer to set a PIN after login, so it isn't offered again on this device */
  pinSkippedAt: timestamp({ withTimezone: true }),
  /** fingerprint unlock (doc: "app PIN or fingerprint"): a WebAuthn platform credential made on this device; the PIN stays the fallback */
  fingerprintId: text(),
  fingerprintKey: text(),
  fingerprintCounter: integer().notNull().default(0),
  fingerprintSetAt: timestamp({ withTimezone: true }),
  /** the last WebAuthn challenge sent to this device; used once, and only for a couple of minutes */
  webauthnChallenge: text(),
  webauthnChallengeAt: timestamp({ withTimezone: true }),
  revokedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});

/** One refresh token per device, rotated on every use (reuse = whole family revoked). */
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: id(),
    userId: uuid().notNull().references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid().notNull().references(() => devices.id, { onDelete: "cascade" }),
    clientId: text().notNull().references(() => appClients.id),
    surface: text({ enum: ["platform", "admin", "teacher", "family"] }).notNull(),
    schoolId: uuid().references(() => schools.id, { onDelete: "cascade" }),
    studentId: uuid(),
    familyId: uuid().notNull(),
    tokenHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    absoluteExpiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    replacedById: uuid(),
    lastUsedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId), index().on(t.familyId)],
);

export const otpCodes = pgTable(
  "otp_codes",
  {
    id: id(),
    mobile: text().notNull(),
    purpose: text({ enum: ["login", "second_factor", "change_mobile"] }).notNull(),
    codeHash: text().notNull(),
    attempts: integer().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    consumedAt: timestamp({ withTimezone: true }),
    ip: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.mobile, t.createdAt)],
);

/** VPS team members and their platform role. */
export const platformStaff = pgTable("platform_staff", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text({ enum: ["super_admin", "onboarding_manager", "support_agent"] }).notNull(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
});
