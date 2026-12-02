import { describe, expect, test } from "bun:test";

/**
 * Round-2 authoring UX issue 12: the "Add logo" error was rendered in the pale accent blue on the
 * page background (1.08:1 at 14px), so a failed save was effectively unreadable. The fix uses the
 * same error token pair as the rest of the admin screens; these tests pin both the colours and the
 * classes so a future restyle cannot quietly bring the unreadable combination back.
 */

function channel(value: number) {
  const normalized = value / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(left: string, right: string) {
  const [lighter, darker] = [luminance(left), luminance(right)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

async function tokenValue(name: string) {
  const css = await Bun.file("src/styles.css").text();
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`Missing --${name} in src/styles.css`);
  return match[1]!;
}

describe("partner logo error contrast", () => {
  test("the error token on the error highlight is readable at 14px (at least 4.5:1)", async () => {
    const ratio = contrast(
      await tokenValue("color-error"),
      await tokenValue("color-error-highlight"),
    );
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("the screen uses the error token pair, not the pale accent", async () => {
    const source = await Bun.file("src/components/admin/site/PartnerLogosManagement.tsx").text();
    expect(source).toContain("bg-[var(--color-error-highlight)]");
    expect(source).toContain("text-[var(--color-error)]");
    expect(source).not.toContain("text-[var(--color-accent)]");
  });
});
