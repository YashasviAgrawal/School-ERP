import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { appClients, schools } from "./schema";

export type School = typeof schools.$inferSelect;
export type AppClient = typeof appClients.$inferSelect;

export async function getSchoolById(id: string) {
  const [s] = await db.select().from(schools).where(eq(schools.id, id));
  return s ?? null;
}

export async function getSchoolByCode(code: string) {
  const [s] = await db.select().from(schools).where(eq(schools.code, code.trim().toUpperCase()));
  return s ?? null;
}

export async function getSchoolBySubdomain(sub: string) {
  const [s] = await db.select().from(schools).where(eq(schools.subdomain, sub.trim().toLowerCase()));
  return s ?? null;
}

export async function getClient(id: string) {
  const [c] = await db.select().from(appClients).where(eq(appClients.id, id));
  return c && c.active ? c : null;
}

/** The branded family client for a school (family-{CODE}), if registered. */
export async function getBrandedFamilyClient(schoolCode: string) {
  return getClient(`family-${schoolCode.trim().toUpperCase()}`);
}

export const COMMON_CLIENTS = {
  platform: "vps-platform",
  admin: "vps-admin",
  teacher: "vps-teacher",
  family: "vps-family",
} as const;
