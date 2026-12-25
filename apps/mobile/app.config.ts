import fs from "node:fs";
import path from "node:path";
import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * One codebase, many apps. APP_BRAND picks apps/mobile/brands/<slug>.json:
 * the common app (asks for a school code on first launch) or a school's own
 * branded app (fixed school, its name, icon, colours and update channel).
 */
export type Brand = {
  slug: string;
  appName: string;
  /** null for the common app: the person types their school's code */
  schoolCode: string | null;
  scheme: string;
  bundleId: string;
  androidPackage: string;
  colors: { brand: string };
  updateChannel: string;
  /** the brand's EAS project (each branded app has its own push credentials); without it the app can't get a push token */
  easProjectId?: string;
};

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function loadBrand(slug = process.env.APP_BRAND || "common", dir = path.join(__dirname, "brands")): Brand {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`APP_BRAND "${slug}" is not a brand slug`);
  const file = path.join(dir, `${slug}.json`);
  if (!fs.existsSync(file)) throw new Error(`No brand file for APP_BRAND="${slug}" (looked for brands/${slug}.json)`);
  const b = JSON.parse(fs.readFileSync(file, "utf8")) as Brand;
  const problems = [
    b.slug !== slug && "slug must match the file name",
    !b.appName?.trim() && "appName is required",
    !(b.schoolCode === null || /^[A-Z0-9-]{2,20}$/.test(b.schoolCode)) && "schoolCode must be null or 2-20 capitals/digits",
    !/^[a-z][a-z0-9]*$/.test(b.scheme ?? "") && "scheme must be lowercase letters and digits",
    !ID.test(b.bundleId ?? "") && "bundleId must look like in.example.app",
    !ID.test(b.androidPackage ?? "") && "androidPackage must look like in.example.app",
    !HEX.test(b.colors?.brand ?? "") && "colors.brand must be a #rrggbb colour",
    !b.updateChannel && "updateChannel is required",
    b.easProjectId !== undefined && !UUID.test(b.easProjectId) && "easProjectId must be the EAS project's id (a UUID)",
  ].filter(Boolean);
  if (problems.length) throw new Error(`brands/${slug}.json: ${problems.join("; ")}`);
  return b;
}

/** The expo-splash-screen settings for a brand: its colour behind, its image (when it has one) 200 points wide. */
export function splash(brand: Brand, image: string | undefined) {
  return { backgroundColor: brand.colors.brand, imageWidth: 200, resizeMode: "contain" as const, ...(image ? { image } : {}) };
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const brand = loadBrand();
  const asset = (name: string) => {
    const own = `./brands/${brand.slug}/${name}`;
    return fs.existsSync(path.join(__dirname, own)) ? own : undefined;
  };
  return {
    ...config,
    name: brand.appName,
    slug: brand.slug === "common" ? "school-erp" : `school-erp-${brand.slug}`,
    scheme: brand.scheme,
    version: "0.1.0",
    orientation: "portrait",
    userInterfaceStyle: "automatic",
    // the icon comes from brands/<slug>/icon.png (scripts/add-brand.mjs makes it from the school's logo)
    icon: asset("icon.png"),
    ios: { bundleIdentifier: brand.bundleId, supportsTablet: false },
    android: { package: brand.androidPackage, adaptiveIcon: { backgroundColor: brand.colors.brand } },
    web: { bundler: "metro", output: "single", name: brand.appName, themeColor: brand.colors.brand },
    plugins: [
      "expo-router",
      "expo-secure-store",
      // the splash: the school's colour, with brands/<slug>/splash.png (or its icon) in the middle when it has one
      ["expo-splash-screen", splash(brand, asset("splash.png") ?? asset("icon.png"))],
      // the app lock: Face ID on an iPhone needs a reason shown the first time (fingerprints need none)
      ["expo-local-authentication", { faceIDPermission: `Open ${brand.appName} with Face ID instead of your app PIN.` }],
      "expo-localization",
      // pushes: Android's small icon is tinted in the school's colour
      ["expo-notifications", { color: brand.colors.brand, ...(asset("notification-icon.png") ? { icon: asset("notification-icon.png") } : {}) }],
      // error reports: a store build with SENTRY_ORG and SENTRY_PROJECT (and the SENTRY_AUTH_TOKEN secret) sends its
      // source maps to Sentry, so stack traces are readable; without them the build skips that step
      ...(process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
        ? [
            ["@sentry/react-native/expo", { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT, url: process.env.SENTRY_URL }] as [
              string,
              object,
            ],
          ]
        : []),
    ],
    experiments: { typedRoutes: true },
    // each brand gets its own over-the-air update channel; an update only reaches builds of the same app version
    runtimeVersion: { policy: "appVersion" },
    updates: {
      ...(brand.easProjectId ? { url: `https://u.expo.dev/${brand.easProjectId}` } : {}),
      requestHeaders: { "expo-channel-name": brand.updateChannel },
    },
    extra: {
      brand,
      apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000",
      ...(brand.easProjectId ? { eas: { projectId: brand.easProjectId } } : {}),
    },
  };
};
