import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { mobileAppKit, type MobileAppKit } from "@erp/contracts";
import { loadBrand } from "../app.config";
import { addBrand, brandJson, kitProblems, nextSteps } from "../scripts/add-brand.mjs";

const sharp = await import("sharp").then((m) => m.default).catch(() => null);

const school = {
  name: "St. Anthony's School",
  code: "STANTHONY",
  slug: "st-anthony",
  brand: { color: "#0F766E", appName: "St. Anthony's", logoUrl: "https://api.example.in/api/v2/public/schools/x/logo?v=1" },
};
const kit = mobileAppKit(school) as MobileAppKit;

/** a PNG's first bytes: enough for its size, nothing more */
function pngHeader(width: number, height: number) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

const serve = (bytes: Buffer, status = 200) => (async () => new Response(status === 200 ? new Uint8Array(bytes) : null, { status })) as unknown as typeof fetch;

let dir: string;
beforeEach(() => {
  dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "add-brand-")), "brands");
  fs.mkdirSync(dir);
  fs.copyFileSync(path.join(__dirname, "../brands/common.json"), path.join(dir, "common.json"));
});

describe("add-brand", () => {
  it("writes a brand file app.config.ts accepts, laid out like the others", async () => {
    const r = await addBrand(kit, { brandsDir: dir, withLogo: false });
    expect(r.created).toBe(true);
    expect(r.written).toEqual([path.join("brands", "st-anthony.json")]);
    const b = loadBrand("st-anthony", dir);
    expect(b).toMatchObject({ appName: "St. Anthony's", schoolCode: "STANTHONY", bundleId: "in.yourerp.stanthony", colors: { brand: "#0f766e" } });
    expect(fs.readFileSync(path.join(dir, "st-anthony.json"), "utf8")).toContain('"colors": { "brand": "#0f766e" },');
  });

  it("keeps the brand's EAS project on a second run and warns when the store id changes", async () => {
    await addBrand(kit, { brandsDir: dir, withLogo: false });
    const file = path.join(dir, "st-anthony.json");
    fs.writeFileSync(file, brandJson({ ...JSON.parse(fs.readFileSync(file, "utf8")), easProjectId: "6f1d6f8a-1c2b-4f3e-9a7b-2d4c5e6f7a8b" }));

    const again = await addBrand({ ...kit, brand: { ...kit.brand, appName: "St. Anthony's App" } }, { brandsDir: dir, withLogo: false });
    expect(again.created).toBe(false);
    expect(loadBrand("st-anthony", dir)).toMatchObject({ appName: "St. Anthony's App", easProjectId: "6f1d6f8a-1c2b-4f3e-9a7b-2d4c5e6f7a8b" });
    expect(again.notes.join(" ")).not.toMatch(/store id changed/);

    const moved = await addBrand(
      { ...kit, brand: { ...kit.brand, bundleId: "in.yourerp.sas", androidPackage: "in.yourerp.sas" } },
      { brandsDir: dir, withLogo: false },
    );
    expect(moved.notes.join(" ")).toMatch(/store id changed from in.yourerp.stanthony to in.yourerp.sas/);
  });

  it("refuses a kit that isn't one, or that would write outside brands/", async () => {
    expect(kitProblems({ slug: "x" })).toEqual([expect.stringMatching(/not an app kit/)]);
    await expect(addBrand({ ...kit, brand: { ...kit.brand, slug: "../evil" } }, { brandsDir: dir, withLogo: false })).rejects.toThrow(/slug must be/);
    expect(fs.readdirSync(dir)).toEqual(["common.json"]);
  });

  it("refuses a store id another brand already has", async () => {
    const clash = { ...kit, brand: { ...kit.brand, slug: "a-pp", bundleId: "in.yourerp.app", androidPackage: "in.yourerp.app", updateChannel: "a-pp" } };
    await expect(addBrand(clash, { brandsDir: dir, withLogo: false })).rejects.toThrow(/brands\/common.json already uses the iOS bundle id in.yourerp.app/);
  });

  it("says so when the school has no logo, and writes no icon", async () => {
    const r = await addBrand({ ...kit, logoUrl: null }, { brandsDir: dir });
    expect(r.notes.join(" ")).toMatch(/no logo yet/);
    expect(fs.existsSync(path.join(dir, "st-anthony", "icon.png"))).toBe(false);
  });

  it("writes nothing when the logo can't be downloaded", async () => {
    await expect(addBrand(kit, { brandsDir: dir, fetchImpl: serve(Buffer.alloc(0), 404), sharp: null })).rejects.toThrow(/HTTP 404/);
    expect(fs.existsSync(path.join(dir, "st-anthony.json"))).toBe(false);
  });

  it.skipIf(!sharp)("makes a square, opaque 1024 icon from any logo", async () => {
    const logo = await sharp!({ create: { width: 300, height: 200, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 0.5 } } })
      .webp()
      .toBuffer();
    const r = await addBrand(kit, { brandsDir: dir, fetchImpl: serve(logo), sharp });
    expect(r.written).toContain(path.join("brands", "st-anthony", "icon.png"));
    const meta = await sharp!(fs.readFileSync(path.join(dir, "st-anthony", "icon.png"))).metadata();
    expect(meta).toMatchObject({ format: "png", width: 1024, height: 1024, hasAlpha: false });
    expect(r.notes.join(" ")).toMatch(/only 300×200 pixels/);
  });

  it("without sharp, uses a PNG logo as it is and leaves other formats to the person", async () => {
    const png = await addBrand(kit, { brandsDir: dir, fetchImpl: serve(pngHeader(512, 512)), sharp: null });
    expect(fs.readFileSync(path.join(dir, "st-anthony", "icon.png")).length).toBe(33);
    expect(png.notes.join(" ")).toMatch(/512×512; app icons should be 1024×1024/);

    fs.rmSync(path.join(dir, "st-anthony"), { recursive: true });
    const jpeg = await addBrand(kit, { brandsDir: dir, fetchImpl: serve(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(40).fill(0)])), sharp: null });
    expect(jpeg.notes.join(" ")).toMatch(/not a PNG/);
    expect(fs.existsSync(path.join(dir, "st-anthony", "icon.png"))).toBe(false);
  });

  it("lists what is left in the person's own shell, without the EAS step once the brand has a project", () => {
    const brand = { ...kit.brand };
    expect(nextSteps(brand, "linux")[0]).toBe("1. Check it:  APP_BRAND=st-anthony npx expo config --type public");
    expect(nextSteps(brand, "win32")[0]).toBe('1. Check it:  $env:APP_BRAND="st-anthony"; npx expo config --type public');
    expect(nextSteps(brand, "linux").join("\n")).toMatch(/2\. Its EAS project, once/);
    const withProject = nextSteps({ ...brand, easProjectId: "6f1d6f8a-1c2b-4f3e-9a7b-2d4c5e6f7a8b" }, "linux");
    expect(withProject.join("\n")).not.toMatch(/eas init/);
    expect(withProject[1]).toBe("2. Build it:  node scripts/build-brands.mjs --only st-anthony");
  });
});
