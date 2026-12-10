import { redirect } from "next/navigation";
import { getClaims, requestMeta, setSessionCookies } from "@/server/auth/web";
import { loginPath } from "@/server/auth/cookies";
import { switchTeacherSchool } from "@/server/core/identity/service";
import { openNotification } from "@/server/core/notifications/open";

/**
 * GET /teacher/notifications/open/{id} — where a tap on the phone's alert lands: the notification
 * is marked read and the exact item opens. A teacher in two schools is switched to the school the
 * alert came from, as the school switcher would.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const claims = await getClaims("teacher");
  if (!claims) redirect(loginPath("teacher"));
  const n = await openNotification(claims.sub, "teacher", id);
  let to = n?.link ?? "/teacher/notifications";
  if (n && n.schoolId !== claims.sch) {
    try {
      await setSessionCookies("teacher", await switchTeacherSchool(claims.sub, n.schoolId, await requestMeta()));
    } catch {
      to = "/teacher/notifications"; // no longer teaching there
    }
  }
  redirect(to);
}
