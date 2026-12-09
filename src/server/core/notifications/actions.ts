"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireClaims } from "@/server/auth/web";
import { baseCookieOptions, CHILD_COOKIE } from "@/server/auth/cookies";
import { withUser } from "@/server/db/tenant";
import { notifications } from "./schema";
import { runAction } from "@/server/auth/run-action";
import { markRead, savePreferences, type Audience, type NotificationCategory } from "./index";

type InboxSurface = "admin" | "teacher" | "family";

export async function markAllReadAction(surface: InboxSurface) {
  const claims = await requireClaims(surface);
  await markRead(claims.sub, "all", surface as Audience);
  revalidatePath(`/${surface}`, "layout");
}

/**
 * Open a notification: mark it read, switch to the right child (family) and
 * deep-link to the exact item.
 */
export async function openNotificationAction(surface: InboxSurface, id: string) {
  const claims = await requireClaims(surface);
  const [n] = await withUser(claims.sub, (tx) =>
    tx.select().from(notifications).where(and(eq(notifications.id, id), eq(notifications.userId, claims.sub))).limit(1),
  );
  if (!n) return;
  await markRead(claims.sub, [n.id], surface as Audience);
  if (surface === "family" && n.studentId && claims.stu?.includes(n.studentId)) {
    (await cookies()).set(CHILD_COOKIE, n.studentId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
  }
  revalidatePath(`/${surface}`, "layout");
  if (n.link?.startsWith(`/${surface}`)) redirect(n.link);
}

/** Notification settings: which alerts push to the phone, and the language they come in. */
export async function savePreferencesAction(surface: InboxSurface, input: { language?: "en" | "hi"; muted?: NotificationCategory[] }) {
  return runAction(async () => {
    const claims = await requireClaims(surface);
    const out = await withUser(claims.sub, (tx) => savePreferences(tx, claims.sub, input));
    revalidatePath(`/${surface}`, "layout");
    return out;
  });
}
