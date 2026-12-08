"use server";

import { cookies } from "next/headers";
import { getAdminContext } from "@/server/context/admin";
import { getFamilyContext } from "@/server/context/family";
import { baseCookieOptions, CHILD_COOKIE, SESSION_PICK_COOKIE } from "./cookies";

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
  (await cookies()).set(CHILD_COOKIE, studentId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
}
