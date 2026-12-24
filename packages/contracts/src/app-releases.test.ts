import { describe, expect, it } from "vitest";
import { AppClientBody, AppReleaseBody, appClientId, belowVersion, compareVersions, parseClientId, updateFor } from "./app-releases";

describe("app versions", () => {
  it("compares versions as numbers, not text", () => {
    expect(compareVersions("1.10.0", "1.9.3")).toBe(1);
    expect(compareVersions("1.2.3", "1.2.3")).toBe(0);
    expect(compareVersions("0.9.9", "1.0.0")).toBe(-1);
    expect(compareVersions("not a version", "0.0.1")).toBe(-1);
  });

  it("says an app below the oldest working version must update, and one below the newest may", () => {
    const rule = { minVersion: "1.2.0", latestVersion: "1.4.0" };
    expect(updateFor("1.1.9", rule)).toBe("required");
    expect(updateFor("1.2.0", rule)).toBe("available");
    expect(updateFor("1.4.0", rule)).toBe("none");
    expect(updateFor("2.0.0", rule)).toBe("none");
    expect(updateFor("0.1.0", null)).toBe("none");
    expect(updateFor("0.1.0", { minVersion: null, latestVersion: "0.2.0" })).toBe("available");
  });

  it("refuses an oldest version newer than the newest, and versions that aren't three numbers", () => {
    expect(AppReleaseBody.safeParse({ minVersion: "1.5.0", latestVersion: "1.4.0", storeUrl: null, note: null }).success).toBe(false);
    expect(AppReleaseBody.safeParse({ minVersion: "1.5", latestVersion: null, storeUrl: null, note: null }).success).toBe(false);
    expect(AppReleaseBody.safeParse({ minVersion: null, latestVersion: "1.4.0", storeUrl: "http://example.com", note: null }).success).toBe(false);
    expect(
      AppReleaseBody.safeParse({
        minVersion: "1.4.0",
        latestVersion: "1.4.0",
        storeUrl: "https://play.google.com/store/apps/details?id=in.yourerp.app",
        note: "Faster fees",
      }).success,
    ).toBe(true);
  });

  it("counts the phones a minimum would stop", () => {
    const inUse = [
      { version: "1.4.0", count: 30 },
      { version: "1.3.2", count: 12 },
      { version: "1.1.0", count: 3 },
    ];
    expect(belowVersion(inUse, "1.4.0")).toBe(15);
    expect(belowVersion(inUse, "1.2.0")).toBe(3);
    expect(belowVersion(inUse, null)).toBe(0);
  });
});

describe("X-Client-Id", () => {
  it("names an app by brand and platform, and the two web panels by name", () => {
    expect(appClientId("stanthony", "android")).toBe("app.stanthony.android");
    expect(parseClientId("app.stanthony.android")).toEqual({ kind: "app", brand: "stanthony", platform: "android" });
    expect(parseClientId(appClientId("common", "web"))).toEqual({ kind: "app", brand: "common", platform: "web" });
    expect(parseClientId("admin-web")).toEqual({ kind: "admin-web" });
    expect(parseClientId("console-web")).toEqual({ kind: "console-web" });
  });

  it("reads nothing else as a client", () => {
    for (const v of [undefined, null, "", "mobile", "app.stanthony", "app.stanthony.windows", "app.St Anthony.ios", "app.a.b.android", "admin"])
      expect(parseClientId(v)).toBeNull();
  });
});

describe("registering an app (app_clients)", () => {
  it("takes a name and one school, or none for every school", () => {
    expect(AppClientBody.parse({ name: "  St. Anthony's  ", schoolId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" })).toEqual({
      name: "St. Anthony's",
      schoolId: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
    });
    expect(AppClientBody.parse({ name: "School ERP", schoolId: null }).schoolId).toBeNull();
  });

  it("refuses an empty or long name, and a school that isn't an id", () => {
    expect(AppClientBody.safeParse({ name: "  ", schoolId: null }).error?.issues[0]?.message).toBe("Enter the app's name, as it shows on the phone");
    expect(AppClientBody.safeParse({ name: "x".repeat(61), schoolId: null }).success).toBe(false);
    expect(AppClientBody.safeParse({ name: "App", schoolId: "STANTHONY" }).success).toBe(false);
    expect(AppClientBody.safeParse({ name: "App" }).success).toBe(false);
  });
});
