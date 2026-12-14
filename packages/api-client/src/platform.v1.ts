// Generated from openapi/platform/v1.json by `npm run api:spec`. Do not edit by hand.

export const basePath = "/api/platform/v1";

export interface Operations {
  /** Modules on, permissions, and the minimum and latest app version */
  getConfig: {
    params: Record<never, never>;
    query: Record<never, never>;
    body: undefined;
    response: {
      surface: "platform";
      apiVersion: string;
      minSupportedVersion: string;
      latestVersion: string;
      updateRequired: boolean;
      updateAvailable: boolean;
      storeUrl: string | null;
      /** Module keys switched on for the school, e.g. attendance, diary */
      modules: Array<string>;
      /** Permission key → scope (school or assigned) */
      permissions: Record<string, string>;
      languages: Array<string>;
    };
  };
}

export const operations = {
  getConfig: { method: "GET", path: "/config", idempotent: false, file: false },
} as const;
