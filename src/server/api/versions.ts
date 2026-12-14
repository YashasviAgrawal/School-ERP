/**
 * Lifecycle of each API surface version (doc, "Versioning rules"): within a version changes are
 * additive only; a breaking change makes a new version of that surface only; an old version stays
 * live for at least one full academic session after its successor ships, and while deprecated it
 * answers with Deprecation and Sunset headers and the admin panel shows a banner.
 */
export type ApiSurface = "auth" | "platform" | "admin" | "teacher" | "family";
export type VersionInfo = { version: string; status: "current" | "deprecated"; released: string; /** ISO date the version stops answering */ sunset?: string; successor?: string };

export const API_VERSIONS: Record<ApiSurface, VersionInfo[]> = {
  auth: [{ version: "v1", status: "current", released: "2026-12-10" }],
  platform: [{ version: "v1", status: "current", released: "2026-12-10" }],
  admin: [{ version: "v1", status: "current", released: "2026-12-10" }],
  teacher: [{ version: "v1", status: "current", released: "2026-12-10" }],
  family: [{ version: "v1", status: "current", released: "2026-12-10" }],
};

export const SURFACE_NAMES: Record<ApiSurface, string> = { auth: "Sign-in", platform: "Platform console", admin: "School admin panel", teacher: "Teacher app", family: "Parent and student apps" };

export function versionInfo(surface: string, version: string, registry = API_VERSIONS) {
  return registry[surface as ApiSurface]?.find((v) => v.version === version) ?? null;
}

/** `/api/teacher/v1/me/today` → { surface: "teacher", version: "v1" } */
export function versionOfPath(pathname: string) {
  const m = /^\/api\/([a-z]+)\/(v\d+)(?:\/|$)/.exec(pathname);
  return m ? { surface: m[1], version: m[2] } : null;
}

/** Headers every answer of this version carries: X-API-Version, and Deprecation and Sunset (RFC 8594) once deprecated. */
export function versionHeaders(pathname: string, registry = API_VERSIONS) {
  const v = versionOfPath(pathname);
  const headers: Record<string, string> = { "X-API-Version": v?.version ?? "v1" };
  const info = v && versionInfo(v.surface, v.version, registry);
  if (info?.status === "deprecated") {
    headers["Deprecation"] = "true";
    if (info.sunset) headers["Sunset"] = new Date(`${info.sunset}T00:00:00Z`).toUTCString();
    if (info.successor) headers["Link"] = `</api/${v!.surface}/${info.successor}>; rel="successor-version"`;
  }
  return headers;
}

/** Deprecated versions still live, soonest sunset first, for the admin panel's banner. */
export function deprecatedVersions(registry = API_VERSIONS) {
  return (Object.entries(registry) as [ApiSurface, VersionInfo[]][])
    .flatMap(([surface, list]) => list.filter((v) => v.status === "deprecated").map((v) => ({ surface, name: SURFACE_NAMES[surface], ...v })))
    .sort((a, b) => (a.sunset ?? "9999").localeCompare(b.sunset ?? "9999"));
}
