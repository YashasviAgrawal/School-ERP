import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getClaims } from "@/server/auth/web";
import { baseCookieOptions, CHILD_COOKIE, loginPath } from "@/server/auth/cookies";
import { openNotification } from "@/server/core/notifications/open";

/**
 * GET /family/notifications/open/{id} — where a tap on the phone's alert lands: the notification
 * is marked read, the app switches to the child it is about, and the exact item opens.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const claims = await getClaims("family");
  if (!claims) redirect(loginPath("family"));
  const n = await openNotification(claims.sub, "family", id);
  if (n?.studentId && claims.stu?.includes(n.studentId)) (await cookies()).set(CHILD_COOKIE, n.studentId, { ...baseCookieOptions(), maxAge: 400 * 24 * 3600 });
  redirect(n?.link ?? "/family/notifications");
}
