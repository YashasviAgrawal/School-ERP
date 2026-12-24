import { Inject, Injectable } from "@nestjs/common";
import {
  APP_PLATFORMS,
  APP_HEADERS,
  AppBrandSlug,
  AppPlatform,
  AppVersion,
  compareVersions,
  parseClientId,
  updateFor,
  type AppConfig,
  type AppReleaseApp,
  type AppReleaseBody,
  type AppReleaseList,
  type AppReleaseRow,
} from "@erp/contracts";
import type { Db, ReportDb } from "@erp/db";
import type { PlatformAccess } from "../auth/access";
import { Errors } from "../common/errors";
import { DB, REPORT_DB } from "../db/db.module";

/** Which app, on which platform, at which version is calling (from its headers); null for anything else, such as the admin panel. */
export type AppStamp = { brand: string; platform: AppPlatform; version: string };

type Headers = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export function appStamp(headers: Headers): AppStamp | null {
  const version = AppVersion.safeParse(one(headers[APP_HEADERS.version]));
  if (!version.success) return null;
  // X-Client-Id names the app; builds from before it sent the brand and platform on their own, and still do
  const client = parseClientId(one(headers[APP_HEADERS.client]));
  if (client?.kind === "app") return { brand: client.brand, platform: client.platform, version: version.data };
  if (client) return null;
  const brand = AppBrandSlug.safeParse(one(headers[APP_HEADERS.brand]));
  const platform = AppPlatform.safeParse(one(headers[APP_HEADERS.platform]));
  return brand.success && platform.success ? { brand: brand.data, platform: platform.data, version: version.data } : null;
}

type Rule = { minVersion: string | null; latestVersion: string | null; storeUrl: string | null; note: string | null };

/** The rules are a handful of rows read on every app call: kept for this long, and dropped at once when this server changes one. */
const RULES_TTL_MS = 30_000;
/** "In use" means signed in with the app in this many days. */
const IN_USE_DAYS = 30;

@Injectable()
export class AppReleasesService {
  private cache: { at: number; rules: Promise<Map<string, Rule>> } | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REPORT_DB) private readonly report: ReportDb,
  ) {}

  private rules(): Promise<Map<string, Rule>> {
    if (this.cache && Date.now() - this.cache.at < RULES_TTL_MS) return this.cache.rules;
    const rules = this.db
      .platform((tx) => tx.appRelease.findMany())
      .then(
        (rows) =>
          new Map(
            rows.map((r) => [`${r.brand}:${r.platform}`, { minVersion: r.minVersion, latestVersion: r.latestVersion, storeUrl: r.storeUrl, note: r.note }]),
          ),
      );
    // a failed read isn't kept: the next call tries again
    rules.catch(() => (this.cache = null));
    this.cache = { at: Date.now(), rules };
    return rules;
  }

  async rule(stamp: AppStamp): Promise<Rule | null> {
    return (await this.rules()).get(`${stamp.brand}:${stamp.platform}`) ?? null;
  }

  /** For the app at launch: update now, may update, or nothing to do. */
  async config(stamp: AppStamp | null): Promise<AppConfig> {
    const rule = stamp ? await this.rule(stamp) : null;
    return {
      update: stamp ? updateFor(stamp.version, rule) : "none",
      minSupportedVersion: rule?.minVersion ?? null,
      latestVersion: rule?.latestVersion ?? null,
      storeUrl: stamp?.platform === "web" ? null : (rule?.storeUrl ?? null),
      note: rule?.note ?? null,
    };
  }

  /** Is this app too old to be served? */
  async tooOld(stamp: AppStamp): Promise<boolean> {
    return updateFor(stamp.version, await this.rule(stamp)) === "required";
  }

  /** The console's page: every app seen lately or with a rule (the common app always), each platform with its rule and the versions in use. */
  async list(): Promise<AppReleaseList> {
    const [rows, seen] = await Promise.all([
      this.db.platform((tx) => tx.appRelease.findMany({ include: { updatedBy: { select: { name: true } } } })),
      this.report.query<{ app_brand: string; app_platform: AppPlatform; app_version: string; n: number; schools: string[] }>(
        `select t.app_brand, t.app_platform::text as app_platform, t.app_version, count(*)::int as n, array_agg(distinct t.school_id::text) as schools
           from refresh_tokens t
          where t.app_brand is not null and t.app_platform is not null and t.app_version is not null
            and t.rotated_at is null and t.revoked_at is null and t.expires_at > now()
            and t.created_at > now() - make_interval(days => $1)
          group by 1, 2, 3`,
        [IN_USE_DAYS],
      ),
    ]);
    const schoolIds = [...new Set(seen.flatMap((s) => s.schools))];
    const names = new Map(
      schoolIds.length
        ? (await this.db.platform((tx) => tx.school.findMany({ where: { id: { in: schoolIds } }, select: { id: true, name: true } }))).map((s) => [
            s.id,
            s.name,
          ])
        : [],
    );
    const brands = [...new Set(["common", ...rows.map((r) => r.brand), ...seen.map((s) => s.app_brand)])].sort((a, b) =>
      a === "common" ? -1 : b === "common" ? 1 : a.localeCompare(b),
    );
    const apps: AppReleaseApp[] = brands.map((brand) => {
      const platforms: AppReleaseRow[] = APP_PLATFORMS.map((platform) => {
        const r = rows.find((x) => x.brand === brand && x.platform === platform);
        const inUse = seen
          .filter((s) => s.app_brand === brand && s.app_platform === platform)
          .map((s) => ({ version: s.app_version, count: s.n }))
          .sort((a, b) => compareVersions(b.version, a.version));
        return {
          brand,
          platform,
          minVersion: r?.minVersion ?? null,
          latestVersion: r?.latestVersion ?? null,
          storeUrl: r?.storeUrl ?? null,
          note: r?.note ?? null,
          updatedAt: r?.updatedAt.toISOString() ?? null,
          updatedBy: r?.updatedBy?.name ?? r?.updatedByName ?? null,
          inUse,
        };
      });
      const schools = [...new Set(seen.filter((s) => s.app_brand === brand).flatMap((s) => s.schools))].map((id) => names.get(id) ?? "A school").sort();
      return { brand, schools, platforms };
    });
    return { apps, days: IN_USE_DAYS };
  }

  async set(who: PlatformAccess, brandRaw: string, platformRaw: string, b: AppReleaseBody): Promise<AppReleaseRow> {
    const brand = AppBrandSlug.safeParse(brandRaw);
    const platform = AppPlatform.safeParse(platformRaw);
    if (!brand.success || !platform.success) throw Errors.notFound("App");
    // a phone updates from its store: an Android or iPhone version needs the store link; on the web, reloading the page is the update
    if (platform.data !== "web" && (b.minVersion || b.latestVersion) && !b.storeUrl) {
      throw Errors.validation("Add the store link, so people can update from the message", { storeUrl: ["Add the store link"] });
    }
    const data = {
      minVersion: b.minVersion,
      latestVersion: b.latestVersion,
      storeUrl: platform.data === "web" ? null : b.storeUrl,
      note: b.note || null,
      updatedById: who.platformUserId,
      updatedByName: who.name,
    };
    await this.db.platform((tx) =>
      tx.appRelease.upsert({
        where: { brand_platform: { brand: brand.data, platform: platform.data } },
        create: { brand: brand.data, platform: platform.data, ...data },
        update: data,
      }),
    );
    this.cache = null;
    const list = await this.list();
    const row = list.apps.find((a) => a.brand === brand.data)?.platforms.find((p) => p.platform === platform.data);
    if (!row) throw Errors.notFound("App");
    return row;
  }
}
