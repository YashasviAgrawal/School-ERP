import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import appConfig, { loadBrand } from "../app.config";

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
  });

  it("every brand file in brands/ is valid", () => {
    const dir = path.join(__dirname, "../brands");
    const slugs = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
    expect(slugs).toContain("vps");
    for (const s of slugs) expect(() => loadBrand(s, dir)).not.toThrow();
  });

  it("refuses an unknown brand or a broken brand file with a clear message", () => {
    expect(() => loadBrand("nope")).toThrow(/No brand file/);
    expect(() => loadBrand("../etc")).toThrow(/not a brand slug/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brand-"));
    fs.writeFileSync(path.join(dir, "bad.json"), JSON.stringify({ slug: "bad", appName: "", schoolCode: "x", scheme: "Bad", bundleId: "nope", androidPackage: "in.x.y", colors: { brand: "red" }, updateChannel: "bad" }));
    expect(() => loadBrand("bad", dir)).toThrow(/appName is required.*schoolCode.*scheme.*bundleId.*colors.brand/);
  });
});
