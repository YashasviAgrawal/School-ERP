import { z } from "zod";

/**
 * Keeping the apps up to date (the design's /config): for each app (the common
 * app or a school's own) and each platform, the oldest version that still works
 * and the newest one out. Below the oldest, the app shows a "Please update"
 * screen it can't get past; below the newest, a banner the person can close.
 */

export const APP_PLATFORMS = ["android", "ios", "web"] as const;
export const AppPlatform = z.enum(APP_PLATFORMS);
export type AppPlatform = z.infer<typeof AppPlatform>;

export const APP_PLATFORM_LABEL: Record<AppPlatform, string> = { android: "Android", ios: "iPhone", web: "Web app" };

/**
 * The headers every app call carries, so the API knows which app and version
 * is asking (the design: "Apps send X-Client-Id, X-App-Version and
 * Accept-Language on every call"). `brand` and `platform` are what builds
 * before X-Client-Id sent; the API still reads them from those builds.
 */
export const APP_HEADERS = { client: "x-client-id", brand: "x-app-brand", platform: "x-app-platform", version: "x-app-version" } as const;

/** The admin panel's and the console's X-Client-Id. */
export const WEB_CLIENTS = ["admin-web", "console-web"] as const;
export type WebClient = (typeof WEB_CLIENTS)[number];

/** Who is calling, from an X-Client-Id: "app.<brand>.<platform>" for an app, "admin-web" or "console-web". */
export type ClientId = { kind: "app"; brand: string; platform: AppPlatform } | { kind: WebClient };

/** Answered to an app below the oldest version that still works. */
export const APP_UPDATE_REQUIRED = "APP_UPDATE_REQUIRED";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const AppVersion = z.string().trim().regex(VERSION, "Write the version as three numbers, like 1.4.0");
export const AppBrandSlug = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{1,40}$/, "Not an app name");

/** An app's X-Client-Id: "app.common.android", "app.stanthony.ios". */
export function appClientId(brand: string, platform: AppPlatform): string {
  return `app.${brand}.${platform}`;
}

/** What an X-Client-Id names, or null for anything else (brand names have no dots, so the parts can't be mistaken). */
export function parseClientId(value: string | null | undefined): ClientId | null {
  if (!value) return null;
  if ((WEB_CLIENTS as readonly string[]).includes(value)) return { kind: value as WebClient };
  const m = /^app\.([^.]+)\.([^.]+)$/.exec(value);
  if (!m) return null;
  const brand = AppBrandSlug.safeParse(m[1]);
  const platform = AppPlatform.safeParse(m[2]);
  return brand.success && platform.success ? { kind: "app", brand: brand.data, platform: platform.data } : null;
}

/** -1, 0 or 1, comparing "1.10.0" after "1.9.3". Anything that isn't three numbers counts as 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (VERSION.test(v) ? v.split(".").map(Number) : [0, 0, 0]);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

export type AppUpdate = "required" | "available" | "none";

/** What a rule says to an app at a version. */
export function updateFor(version: string, rule: { minVersion: string | null; latestVersion: string | null } | null): AppUpdate {
  if (!rule) return "none";
  if (rule.minVersion && compareVersions(version, rule.minVersion) < 0) return "required";
  if (rule.latestVersion && compareVersions(version, rule.latestVersion) < 0) return "available";
  return "none";
}

/** GET /public/app-config: what the calling app should do about its version. */
export const AppConfig = z.object({
  update: z.enum(["required", "available", "none"]),
  minSupportedVersion: z.string().nullable(),
  latestVersion: z.string().nullable(),
  /** the store page to update from; null on the web, where reloading the page is the update */
  storeUrl: z.string().nullable(),
  /** a line from the platform team, shown with the update: what is new, or why it is needed */
  note: z.string().nullable(),
});
export type AppConfig = z.infer<typeof AppConfig>;

/** One app on one platform, as the console shows it. */
export const AppReleaseRow = z.object({
  brand: z.string(),
  platform: AppPlatform,
  minVersion: z.string().nullable(),
  latestVersion: z.string().nullable(),
  storeUrl: z.string().nullable(),
  note: z.string().nullable(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
  /** phones (and web browsers) signed in with this app in the last 30 days, by version, newest first */
  inUse: z.array(z.object({ version: z.string(), count: z.number().int() })),
});
export type AppReleaseRow = z.infer<typeof AppReleaseRow>;

/**
 * The design's app_clients: which school an app may reach. A school's own app
 * reaches that school alone, and the server keeps every sign-in from it there;
 * the common app reaches every school. An app that isn't registered can't sign
 * anyone in.
 */
export const AppClientInfo = z.object({
  /** the app's name on the phone */
  name: z.string(),
  /** the one school it reaches; null for every school */
  school: z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type AppClientInfo = z.infer<typeof AppClientInfo>;

/** The common app: on every school's listing, never tied to one school. */
export const COMMON_APP = "common";

export const AppReleaseApp = z.object({
  brand: z.string(),
  /** the schools whose people signed in with it lately (a school's own app has one) */
  schools: z.array(z.string()),
  /** null: not registered, so it signs no one in */
  client: AppClientInfo.nullable(),
  platforms: z.array(AppReleaseRow),
});
export type AppReleaseApp = z.infer<typeof AppReleaseApp>;

export const AppReleaseList = z.object({ apps: z.array(AppReleaseApp), days: z.number().int() });
export type AppReleaseList = z.infer<typeof AppReleaseList>;

const Https = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s]+$/, "The store link starts with https://");

/** PUT /platform/app-releases/:brand/:platform */
export const AppReleaseBody = z
  .object({
    minVersion: AppVersion.nullable(),
    latestVersion: AppVersion.nullable(),
    storeUrl: Https.nullable(),
    note: z.string().trim().max(300).nullable(),
  })
  .refine((b) => !b.minVersion || !b.latestVersion || compareVersions(b.minVersion, b.latestVersion) <= 0, {
    message: "The oldest version that works can't be newer than the newest version",
    path: ["minVersion"],
  });
export type AppReleaseBody = z.infer<typeof AppReleaseBody>;

/** PUT /platform/app-clients/:brand: register an app, or change its name or school. */
export const AppClientBody = z.object({
  name: z.string().trim().min(1, "Enter the app's name, as it shows on the phone").max(60),
  /** the one school it reaches; null for every school */
  schoolId: z.uuid().nullable(),
});
export type AppClientBody = z.infer<typeof AppClientBody>;

/** Error codes: an app that isn't registered, and a person with no place in the app's school. */
export const APP_NOT_REGISTERED = "APP_NOT_REGISTERED";
export const NOT_IN_APP_SCHOOL = "NOT_IN_APP_SCHOOL";

/** How many of the phones in use a minimum would send to the update screen. */
export function belowVersion(inUse: { version: string; count: number }[], min: string | null): number {
  if (!min) return 0;
  return inUse.filter((v) => compareVersions(v.version, min) < 0).reduce((n, v) => n + v.count, 0);
}
