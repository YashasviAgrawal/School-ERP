import { describe, expect, it } from "vitest";
import { mobileAppIdPart, mobileAppKit, mobileBrandFile } from "./mobile-app";

const vps = { name: "Vidya Public School", code: "VPS", slug: "vps", brand: { color: "#4338CA", appName: "VPS School", logoUrl: null } };

describe("mobileAppIdPart", () => {
  it("drops dashes and starts with a letter", () => {
    expect(mobileAppIdPart("vps")).toBe("vps");
    expect(mobileAppIdPart("vps-jaipur")).toBe("vpsjaipur");
    expect(mobileAppIdPart("21st-century")).toBe("s21stcentury");
  });
});

describe("mobileBrandFile", () => {
  it("gives the VPS brand file the repository already has", () => {
    expect(mobileBrandFile(vps)).toEqual({
      slug: "vps",
      appName: "VPS School",
      schoolCode: "VPS",
      scheme: "vpsschool",
      bundleId: "in.yourerp.vps",
      androidPackage: "in.yourerp.vps",
      colors: { brand: "#4338ca" },
      updateChannel: "vps",
    });
  });

  it("is null while the school has no app name: it uses the common app", () => {
    expect(mobileBrandFile({ ...vps, brand: { ...vps.brand, appName: null } })).toBeNull();
    expect(mobileBrandFile({ ...vps, brand: { ...vps.brand, appName: "   " } })).toBeNull();
  });

  it("takes the default colour when the school has none, and another id prefix when asked", () => {
    const b = mobileBrandFile({ ...vps, slug: "st-anthony", brand: { color: null, appName: " St. Anthony's " } }, "com.example");
    expect(b).toMatchObject({
      appName: "St. Anthony's",
      colors: { brand: "#4338ca" },
      bundleId: "com.example.stanthony",
      scheme: "stanthonyschool",
      updateChannel: "st-anthony",
    });
  });
});

describe("mobileAppKit", () => {
  it("carries the logo link for the icon", () => {
    expect(mobileAppKit({ ...vps, brand: { ...vps.brand, logoUrl: "https://api.example.in/logo" } })).toMatchObject({
      kit: 1,
      brand: { slug: "vps" },
      logoUrl: "https://api.example.in/logo",
    });
    expect(mobileAppKit(vps)?.logoUrl).toBeNull();
    expect(mobileAppKit({ ...vps, brand: { ...vps.brand, appName: null } })).toBeNull();
  });
});
