import { boolean, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createdAt, emptyTextArray, id, updatedAt } from "@/server/db/columns";

/** Subscription plans: which modules a school gets. Platform table (no school_id). */
export const plans = pgTable("plans", {
  id: id(),
  key: text().notNull().unique(),
  name: text().notNull(),
  description: text(),
  modules: text().array().notNull().default(emptyTextArray),
  priceNote: text(),
  sortOrder: integer().notNull().default(0),
  createdAt: createdAt(),
});

/** The tenants. Platform table: readable by the app, written by the platform console. */
export const schools = pgTable("schools", {
  id: id(),
  code: text().notNull().unique(),
  name: text().notNull(),
  shortName: text(),
  board: text().notNull().default("CBSE"),
  addressLine: text(),
  city: text(),
  state: text(),
  pincode: text(),
  phone: text(),
  email: text(),
  website: text(),
  timeZone: text().notNull().default("Asia/Kolkata"),
  logoUrl: text(),
  brandColor: text().notNull().default("#4f46e5"),
  accentColor: text(),
  subdomain: text().unique(),
  planKey: text().notNull().default("standard"),
  status: text({ enum: ["onboarding", "active", "suspended"] }).notNull().default("onboarding"),
  goLiveAt: timestamp({ withTimezone: true }),
  /**
   * Deletion on the school's request: set by VPS on a suspended school, carried out by the
   * worker once due (30 days later, so a mistake can still be undone).
   */
  deletionDueAt: timestamp({ withTimezone: true }),
  deletionRequestedBy: text(),
  deletionReason: text(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Modules switched on per school. */
export const schoolModules = pgTable(
  "school_modules",
  {
    schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
    moduleKey: text().notNull(),
    enabled: boolean().notNull().default(true),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.schoolId, t.moduleKey] })],
);

/**
 * Every app build registers a client. The server only issues tokens for the
 * schools the client allows: school_id NULL means "all schools" (common apps).
 */
export const appClients = pgTable("app_clients", {
  id: text().primaryKey(),
  name: text().notNull(),
  type: text({ enum: ["platform", "admin", "teacher", "family"] }).notNull(),
  schoolId: uuid().references(() => schools.id, { onDelete: "cascade" }),
  minSupportedVersion: text().notNull().default("1.0.0"),
  latestVersion: text().notNull().default("1.0.0"),
  storeUrl: text(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
});

/**
 * Audited support access: a VPS team member may open a school's data only with
 * a reason, for a limited time. Every grant and every view is audited in the
 * school's own log, so the school can see when VPS looked and why.
 */
export const supportGrants = pgTable("support_grants", {
  id: id(),
  schoolId: uuid().notNull().references(() => schools.id, { onDelete: "cascade" }),
  userId: uuid().notNull(),
  userName: text().notNull(),
  reason: text().notNull(),
  ticketRef: text(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  revokedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
});
