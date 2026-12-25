import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mobileBrandFile } from "@erp/contracts";
import appConfig, { loadBrand, splash } from "../app.config";

const saved = process.env.APP_BRAND;
afterEach(() => {
  if (saved === undefined) delete process.env.APP_BRAND;
  else process.env.APP_BRAND = saved;
});

describe("brands", () => {
  it("builds the common app when APP_BRAND is not set", () => {
    delete process.env.APP_BRAND;
    const c = appConfig({ config: {} } as never);
    expect(c.name).toBe("School ERP");
    expect(c.slug).toBe("school-erp");
    expect((c.extra as { brand: { schoolCode: null } }).brand.schoolCode).toBeNull();
  });

  it("resolves the VPS brand with its own name, ids, colour and update channel", () => {
    process.env.APP_BRAND = "vps";
    const c = appConfig({ config: {} } as never);
    expect(c).toMatchObject({ name: "VPS School", slug: "school-erp-vps", scheme: "vpsschool" });
    expect(c.ios?.bundleIdentifier).toBe("in.yourerp.vps");
    expect(c.android?.package).toBe("in.yourerp.vps");
    expect(c.updates?.requestHeaders).toEqual({ "expo-channel-name": "vps" });
    expect(c.runtimeVersion).toEqual({ policy: "appVersion" });
    // no EAS project yet: no update server either
    expect(c.updates?.url).toBeUndefined();
  });

  it("every brand file in brands/ is valid", () => {
    const dir = path.join(__dirname, "../brands");
    const slugs = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5));
    expect(slugs).toContain("vps");
    for (const s of slugs) expect(() => loadBrand(s, dir)).not.toThrow();
  });

  it("adds push notifications in the school's colour, and the EAS project when the brand has one", () => {
    process.env.APP_BRAND = "vps";
    const c = appConfig({ config: {} } as never);
    expect(c.plugins).toContainEqual(["expo-notifications", { color: "#4338ca" }]);
    expect((c.extra as { eas?: unknown }).eas).toBeUndefined();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brand-"));
    const base = JSON.parse(fs.readFileSync(path.join(__dirname, "../brands/vps.json"), "utf8")) as Record<string, unknown>;
    fs.writeFileSync(path.join(dir, "vps.json"), JSON.stringify({ ...base, easProjectId: "6f1d6f8a-1c2b-4f3e-9a7b-2d4c5e6f7a8b" }));
    expect(loadBrand("vps", dir).easProjectId).toBe("6f1d6f8a-1c2b-4f3e-9a7b-2d4c5e6f7a8b");
    fs.writeFileSync(path.join(dir, "vps.json"), JSON.stringify({ ...base, easProjectId: "vps-project" }));
    expect(() => loadBrand("vps", dir)).toThrow(/easProjectId must be the EAS project's id/);
  });

  it("gives each brand a splash in its own colour, with its image when it has one", () => {
    process.env.APP_BRAND = "vps";
    const c = appConfig({ config: {} } as never);
    // VPS has no icon in brands/vps/ yet: the colour alone
    expect(c.plugins).toContainEqual(["expo-splash-screen", { backgroundColor: "#4338ca", imageWidth: 200, resizeMode: "contain" }]);
    expect(splash(loadBrand("vps"), "./brands/vps/icon.png")).toEqual({
      backgroundColor: "#4338ca",
      imageWidth: 200,
      resizeMode: "contain",
      image: "./brands/vps/icon.png",
    });
  });

  it("accepts every brand file the console's app kit can give", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brand-"));
    const schools = [
      { slug: "vps", code: "VPS", appName: "VPS School", color: "#4338ca" },
      { slug: "st-anthony", code: "STANTHONY", appName: "St. Anthony's", color: "#0F766E" },
      { slug: "21st-century", code: "21C", appName: "21st Century", color: null },
      { slug: "vps-jaipur-2", code: "VPS-JAIPUR", appName: "VPS Jaipur", color: "not a colour" },
    ];
    for (const s of schools) {
      const file = mobileBrandFile({ name: s.appName, code: s.code, slug: s.slug, brand: { color: s.color, appName: s.appName } });
      fs.writeFileSync(path.join(dir, `${s.slug}.json`), JSON.stringify(file));
      expect(() => loadBrand(s.slug, dir)).not.toThrow();
    }
  });

  it("refuses an unknown brand or a broken brand file with a clear message", () => {
    expect(() => loadBrand("nope")).toThrow(/No brand file/);
    expect(() => loadBrand("../etc")).toThrow(/not a brand slug/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brand-"));
    fs.writeFileSync(
      path.join(dir, "bad.json"),
      JSON.stringify({
        slug: "bad",
        appName: "",
        schoolCode: "x",
        scheme: "Bad",
        bundleId: "nope",
        androidPackage: "in.x.y",
        colors: { brand: "red" },
        updateChannel: "bad",
      }),
    );
    expect(() => loadBrand("bad", dir)).toThrow(/appName is required.*schoolCode.*scheme.*bundleId.*colors.brand/);
  });
});
