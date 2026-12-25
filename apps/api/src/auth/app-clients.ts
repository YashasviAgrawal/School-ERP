import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { APP_NOT_REGISTERED, NOT_IN_APP_SCHOOL } from "@erp/contracts";
import { AppError } from "../common/errors";
import { DB, type Db } from "../db/db.module";

/**
 * Where the calling app may go (the design's app_clients): every school (the
 * common app, or no app at all, such as the admin panel), one school (that
 * school's own app), or none (an app that isn't registered).
 */
export type AppReach = { kind: "any" } | { kind: "school"; school: { id: string; code: string; name: string } } | { kind: "none"; brand: string };

const ANY: AppReach = { kind: "any" };

/** A handful of rows read at every sign-in and renewal: kept this long, and dropped at once when this server changes one. */
const TTL_MS = 30_000;

export const reaches = (r: AppReach, schoolId: string) => r.kind === "any" || (r.kind === "school" && r.school.id === schoolId);

export const appNotRegistered = () =>
  new AppError(APP_NOT_REGISTERED, "This app isn't set up for signing in yet. Please contact the school office.", HttpStatus.FORBIDDEN);

/** Someone signing in to a school's own app with no place in that school (the design's words). */
export function notInAppSchool(school: string, what: "number" | "account" | "student") {
  if (what === "number")
    return new AppError(NOT_IN_APP_SCHOOL, `This number is not registered with ${school}. Please contact the school office.`, HttpStatus.FORBIDDEN);
  if (what === "account")
    return new AppError(NOT_IN_APP_SCHOOL, `This account is not registered with ${school}. Please contact the school office.`, HttpStatus.FORBIDDEN);
  return new AppError(NOT_IN_APP_SCHOOL, `This student is not registered with ${school}. Please contact the school office.`, HttpStatus.FORBIDDEN);
}

/**
 * "The rule is enforced on the server, not in the app": every sign-in, renewal,
 * school switch and child link is kept to the schools the calling app reaches.
 * A sign-in remembers the app it started in, so a token from a school's own
 * app never reaches another school, whatever a later call says it is.
 */
@Injectable()
export class AppClientsService {
  private cache: { at: number; rows: Promise<Map<string, AppReach>> } | null = null;

  constructor(@Inject(DB) private readonly db: Db) {}

  private rows(): Promise<Map<string, AppReach>> {
    if (this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.rows;
    const rows = this.db
      .platform((tx) => tx.appClient.findMany({ select: { brand: true, onlySchool: { select: { id: true, code: true, name: true } } } }))
      .then((list) => new Map<string, AppReach>(list.map((c) => [c.brand, c.onlySchool ? { kind: "school", school: c.onlySchool } : ANY])));
    rows.catch(() => (this.cache = null));
    this.cache = { at: Date.now(), rows };
    return rows;
  }

  /** After the console changes an app (other copies of the API catch up within 30 seconds). */
  drop() {
    this.cache = null;
  }

  /** The reach of the app with this brand; no app at all reaches every school, as the common app does. */
  async reach(brand: string | null | undefined): Promise<AppReach> {
    if (!brand) return ANY;
    return (await this.rows()).get(brand) ?? { kind: "none", brand };
  }

  /** One read of the apps, looked up without waiting (inside a transaction that mustn't wait on another connection). */
  async snapshot(): Promise<(brand: string | null | undefined) => AppReach> {
    const rows = await this.rows();
    return (brand) => (brand ? (rows.get(brand) ?? { kind: "none", brand }) : ANY);
  }

  /** The narrowest reach of these apps (the app a sign-in started in, and the one a call comes from). */
  async reachOf(brands: (string | null | undefined)[]): Promise<AppReach> {
    let out: AppReach = ANY;
    for (const brand of new Set(brands.filter(Boolean))) {
      const r = await this.reach(brand);
      if (r.kind === "none") return r;
      if (r.kind === "school") {
        if (out.kind === "school" && out.school.id !== r.school.id) return { kind: "none", brand: brand! };
        out = r;
      }
    }
    return out;
  }
}
