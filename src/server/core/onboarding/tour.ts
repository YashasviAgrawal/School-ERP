import { and, eq, sql } from "drizzle-orm";
import { db } from "@/server/db/client";
import { users } from "@/server/core/identity/schema";

/**
 * The first-launch tour (doc: "A three-screen tour on first launch and a short
 * help clip on each main screen"). It is remembered per person and per app: a
 * teacher who is also a parent sees each app's tour once, on any phone.
 */
export const TOUR_APPS = ["teacher", "family"] as const;
export type TourApp = (typeof TOUR_APPS)[number];

export const isTourApp = (v: unknown): v is TourApp => (TOUR_APPS as readonly unknown[]).includes(v);

export function tourSeen(user: { toursSeen: readonly string[] | null }, app: TourApp) {
  return (user.toursSeen ?? []).includes(app);
}

export async function tourStatus(userId: string, app: TourApp) {
  const [u] = await db.select({ seen: users.toursSeen }).from(users).where(eq(users.id, userId));
  return { app, seen: tourSeen({ toursSeen: u?.seen ?? [] }, app) };
}

/** Finished or skipped: either way it is not shown again on its own. "Take the tour" under More replays it. */
export async function markTourSeen(userId: string, app: TourApp) {
  await db
    .update(users)
    .set({ toursSeen: sql`array_append(${users.toursSeen}, ${app})` })
    .where(and(eq(users.id, userId), sql`not (${app} = any(${users.toursSeen}))`));
  return { app, seen: true };
}
