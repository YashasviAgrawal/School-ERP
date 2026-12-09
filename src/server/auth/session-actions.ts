"use server";

import { cookies } from "next/headers";
import { getAdminContext } from "@/server/context/admin";
import { getFamilyContext } from "@/server/context/family";
import { baseCookieOptions, CHILD_COOKIE, SESSION_PICK_COOKIE, YEAR_COOKIE } from "./cookies";

/** Session picker: view past academic years (read-only). */
export async function selectSessionAction(sessionId: string) {
  const ctx = await getAdminContext();
  if (!ctx.sessions.some((s) => s.id === sessionId)) return;
  (await cookies()).set(`${SESSION_PICK_COOKIE}_${ctx.school.id}`, sessionId, { ...baseCookieOptions(), maxAge: 30 * 24 * 3600 });
}

/** Sibling switch: the app remembers the last child picked. */
export async function selectChildAction(studentId: string) {
  const ctx = await getFamilyContext();
  if (!ctx.children.some((c) => c.id === studentId)) return;
  const jar = await cookies();
  jar.set(CHILD_COOKIE, studentId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
  // another child opens in this year
  jar.delete(YEAR_COOKIE);
}

/**
 * The parent app's year picker: look at a past year the child was in (read-only), or back to
 * this year. Kept for this browsing session only, so the app always opens in the current year.
 */
export async function selectYearAction(studentId: string, sessionId: string | null) {
  const ctx = await getFamilyContext();
  const child = ctx.children.find((c) => c.id === studentId);
  if (!child) return;
  const year = sessionId ? child.years.find((y) => y.sessionId === sessionId) : null;
  const jar = await cookies();
  if (!year || year.current) jar.delete(YEAR_COOKIE);
  else {
    jar.set(CHILD_COOKIE, studentId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
    jar.set(YEAR_COOKIE, `${studentId}:${year.sessionId}`, baseCookieOptions());
  }
}
