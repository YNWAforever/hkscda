import { describe, expect, test } from "bun:test";
import { brand } from "./brand";

describe("HKSCDA brand contract", () => {
  test("uses the authentic organisation identity and canonical sampled colours", () => {
    expect(brand.nameZh).toBe("香港拯救貓狗協會");
    expect(brand.nameEn).toBe("HK SAVING CAT AND DOG ASSOCIATION LIMITED");
    expect(brand.logo.alt).toBe("香港拯救貓狗協會 HKSCDA");
    expect(brand.colors).toEqual({ blue: "#05648E", magenta: "#A61C56" });
  });

  test("ships a local non-trivial JPEG logo asset", async () => {
    const asset = Bun.file(`public${brand.logo.src}`);
    expect(asset.type).toBe("image/jpeg");
    expect(asset.size).toBeGreaterThan(50_000);
  });

  test("ships the small logo copy beside it", async () => {
    const asset = Bun.file(`public${brand.logo.smallSrc}`);
    expect(asset.type).toBe("image/jpeg");
    expect(asset.size).toBeGreaterThan(5_000);
    expect(asset.size).toBeLessThan(20_000);
  });

  test("ships a multi-size ICO at the browser fallback path", async () => {
    expect(brand.logo.faviconSrc).toBe("/favicon.ico");
    const icon = Buffer.from(await Bun.file(`public${brand.logo.faviconSrc}`).arrayBuffer());
    expect(icon.readUInt32LE(0)).toBe(0x00010000);
    const sizes = [16, 32, 48];
    expect(icon.readUInt16LE(4)).toBe(sizes.length);
    for (const [index, size] of sizes.entries()) {
      const entry = 6 + index * 16;
      expect(icon[entry]).toBe(size);
      expect(icon[entry + 1]).toBe(size);
      const length = icon.readUInt32LE(entry + 8);
      const offset = icon.readUInt32LE(entry + 12);
      expect(length).toBeGreaterThan(0);
      expect(offset + length).toBeLessThanOrEqual(icon.length);
    }
  });
});
