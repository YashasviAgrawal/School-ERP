import { CalendarClock } from "lucide-react";
import { deprecatedVersions, type ApiSurface } from "@/server/api/versions";
import { fmtDate } from "@/lib/dates";

/** What stops working, and what the school does about it (the platform console's API is not the school's). */
const SAY: Partial<Record<ApiSurface, { what: string; ask: string }>> = {
  auth: { what: "Older versions of the teacher and parent apps", ask: "Ask staff and parents to update their apps" },
  teacher: { what: "Older versions of the teacher app", ask: "Ask teachers to update the app" },
  family: { what: "Older versions of the parent app", ask: "Ask parents to update the app" },
  admin: { what: "Integrations using the admin panel's API", ask: "Move them to the new version" },
};

/**
 * Doc, "Versioning rules": a deprecated API version answers with Deprecation and Sunset headers,
 * and the admin panel shows a banner. Nothing shows while every version is current.
 */
export function ApiRetiringBanner({ registry }: { registry?: Parameters<typeof deprecatedVersions>[0] }) {
  const retiring = deprecatedVersions(registry).filter((v) => SAY[v.surface]);
  if (!retiring.length) return null;
  return (
    <div role="status" data-testid="api-retiring" className="border-b border-warning/30 bg-warning-soft px-4 py-2 text-sm">
      {retiring.map((v) => {
        const say = SAY[v.surface]!;
        return (
          <p key={`${v.surface}.${v.version}`} className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center">
            <CalendarClock className="size-4 shrink-0 text-warning" aria-hidden />
            <span className="font-medium">
              {say.what} stop working {v.sunset ? `on ${fmtDate(v.sunset, "medium").replace(/ /g, "\u00a0")}` : "soon"}.
            </span>
            <span className="text-muted-foreground">
              {say.ask} before then. ({v.name} API {v.version} is being retired{v.successor ? ` for ${v.successor}` : ""}.)
            </span>
          </p>
        );
      })}
    </div>
  );
}
