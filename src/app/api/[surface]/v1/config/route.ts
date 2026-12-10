import { api } from "@/server/http/api";
import { getClient } from "@/server/core/platform/schools";
import { verifyAccessToken, type Surface } from "@/server/core/identity/tokens";
import { withTenant } from "@/server/db/tenant";
import { loadEnabledModules, loadPermissionSet } from "@/server/core/rbac/engine";
import { getCurrentSession } from "@/server/core/academics/sessions";
import { AppError } from "@/server/core/http/errors";
import { noticeStatus } from "@/server/core/privacy/service";
import { isTourApp, tourStatus } from "@/server/core/onboarding/tour";
import { webPushKey } from "@/server/core/notifications/push";

/**
 * GET /api/{surface}/v1/config — modules on for the school, the user's
 * permissions, and minSupportedVersion / latestVersion for the calling app.
 * Apps build their menus from this answer.
 */
export const GET = api({}, async (ctx) => {
  const surface = ctx.params.surface as Surface;
  if (!["platform", "admin", "teacher", "family"].includes(surface)) throw new AppError("NOT_FOUND", "Unknown surface.", 404);
  const client = ctx.clientId ? await getClient(ctx.clientId) : null;
  const token = ctx.req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const claims = await verifyAccessToken(token, surface);

  let modules: string[] = [];
  let permissions: Record<string, string> = {};
  if (claims?.sch && (surface === "admin" || surface === "teacher")) {
    const set = await withTenant({ schoolId: claims.sch, userId: claims.sub }, async (tx) => {
      const session = await getCurrentSession(tx, claims.sch!);
      return loadPermissionSet(tx, claims.sch!, claims.sub, session?.id ?? null);
    });
    modules = [...set.enabledModules];
    permissions = Object.fromEntries(set.grants);
  } else if (claims?.sch) {
    modules = [...(await withTenant({ schoolId: claims.sch }, (tx) => loadEnabledModules(tx, claims.sch!)))];
  }
  // family apps show the privacy notice until this version is read (doc: DPDP, first login)
  const privacy = surface === "family" && claims ? await noticeStatus(claims.sub) : undefined;
  // teacher and family apps show their first-launch tour until it is finished or skipped
  const tour = isTourApp(surface) && claims ? await tourStatus(claims.sub, surface) : undefined;
  const below = (v: string | null, min: string) => !!v && v.localeCompare(min, undefined, { numeric: true }) < 0;
  return {
    surface,
    apiVersion: "v1",
    minSupportedVersion: client?.minSupportedVersion ?? "1.0.0",
    latestVersion: client?.latestVersion ?? "1.0.0",
    updateRequired: client ? below(ctx.appVersion, client.minSupportedVersion) : false,
    updateAvailable: client ? below(ctx.appVersion, client.latestVersion) : false,
    storeUrl: client?.storeUrl ?? null,
    modules,
    permissions,
    languages: ["en", "hi"],
    ...(privacy ? { privacyNotice: { version: privacy.version, acknowledged: privacy.acknowledged } } : {}),
    ...(tour ? { tour: { seen: tour.seen } } : {}),
    // the installed apps subscribe to web push with this key (null: push isn't set up)
    ...(isTourApp(surface) ? { webPushKey: webPushKey() } : {}),
  };
});
