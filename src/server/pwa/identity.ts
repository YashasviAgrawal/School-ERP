import { getBrandedFamilyClient, getSchoolByCode } from "@/server/core/platform/schools";

/**
 * What each installable app is called and looks like on a phone's home screen. The teacher app is
 * one common app; the parent app is the common VPS app, or a school's own when opened from its
 * link (doc, "School-branded app builds": app name, icon, colours and a client tied to one school;
 * "A branded app opens straight to its school's login").
 */
export type PwaApp = "teacher" | "family";
export const PWA_APPS: PwaApp[] = ["teacher", "family"];
export const isPwaApp = (s: string): s is PwaApp => (PWA_APPS as string[]).includes(s);

export const VPS_INDIGO = "#4f46e5";
export const ICON_SIZES = [192, 512] as const;

export type AppIdentity = {
  app: PwaApp;
  /** stable id: installs of the common and a branded app are separate apps on the phone */
  id: string;
  name: string;
  shortName: string;
  description: string;
  startUrl: string;
  scope: string;
  themeColor: string;
  /** the branded school, when there is one */
  school: { code: string; name: string; logoUrl: string | null; brandColor: string } | null;
  /** query string for this app's icon route (empty for the common apps) */
  iconQuery: string;
};

/** Words a school's name ends with that a home-screen label can do without. */
const GENERIC = /^(public|school|schools|senior|secondary|higher|sr\.?|sec\.?|convent|international|english|medium|academy|vidyalaya)$/i;

/** A home-screen label: the school's own short name, or its name without "Public School" and the like, at most 14 characters. */
export function shortLabel(name: string, shortName?: string | null) {
  const s = (shortName ?? "").trim();
  if (s && s.length <= 14) return s;
  let words = name.trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && GENERIC.test(words[words.length - 1])) words = words.slice(0, -1);
  const core = words.join(" ");
  if (core.length <= 14) return core;
  let out = "";
  for (const w of words) {
    if ((out ? out.length + 1 : 0) + w.length > 14) break;
    out = out ? `${out} ${w}` : w;
  }
  return out.length >= 4 ? out : core.slice(0, 14);
}

/** The app's identity; a school code that isn't a live branded school falls back to the common app. */
export async function appIdentity(app: PwaApp, schoolCode?: string | null): Promise<AppIdentity> {
  if (app === "family" && schoolCode && /^[A-Za-z0-9-]{2,20}$/.test(schoolCode)) {
    const school = await getSchoolByCode(schoolCode);
    if (school && school.status !== "suspended" && (await getBrandedFamilyClient(school.code))) {
      const q = `school=${encodeURIComponent(school.code)}`;
      return {
        app,
        id: `/family?${q}`,
        name: school.name,
        shortName: shortLabel(school.name, school.shortName),
        description: `Attendance, homework, results and notices from ${school.name}.`,
        startUrl: `/family?${q}`,
        scope: "/family",
        themeColor: school.brandColor || VPS_INDIGO,
        school: { code: school.code, name: school.name, logoUrl: school.logoUrl, brandColor: school.brandColor || VPS_INDIGO },
        iconQuery: `?${q}`,
      };
    }
  }
  if (app === "teacher")
    return {
      app,
      id: "/teacher",
      name: "VPS Teacher",
      shortName: "VPS Teacher",
      description: "Attendance, diary, marks and parent requests for your classes.",
      startUrl: "/teacher",
      scope: "/teacher",
      themeColor: VPS_INDIGO,
      school: null,
      iconQuery: "",
    };
  return {
    app,
    id: "/family",
    name: "VPS Parent",
    shortName: "VPS Parent",
    description: "Attendance, homework, results and notices for your children, from every school.",
    startUrl: "/family",
    scope: "/family",
    themeColor: VPS_INDIGO,
    school: null,
    iconQuery: "",
  };
}

/** The web app manifest for an app. */
export function manifestFor(a: AppIdentity) {
  const icon = (size: number, purpose: "any" | "maskable") => ({
    src: `/pwa/${a.app}/icon/${size}${purpose === "maskable" ? "/maskable" : ""}${a.iconQuery}`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose,
  });
  return {
    id: a.id,
    name: a.name,
    short_name: a.shortName,
    description: a.description,
    lang: "en-IN",
    dir: "ltr",
    start_url: a.startUrl,
    scope: a.scope,
    display: "standalone",
    orientation: "portrait",
    background_color: "#f8f9fb",
    theme_color: a.themeColor,
    categories: ["education"],
    icons: ICON_SIZES.flatMap((s) => [icon(s, "any"), icon(s, "maskable")]),
  };
}
