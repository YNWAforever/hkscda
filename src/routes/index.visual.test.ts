import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TrustedPartners } from "../components/site/home/PartnerLogos";
import { originalPartnerLogos } from "../lib/site/partnerLogos/originals";
import { ImpactBand } from "../components/site/home/ImpactBand";

const source = () => readFileSync(join(process.cwd(), "src/routes/index.tsx"), "utf8");

/**
 * The home page is now composed from src/components/site/home/*, so the
 * destination assertions read those modules rather than the route file. The
 * canonical still lives in the route head, so that one stays here.
 */
const homeModules = () =>
  [
    "HomeHero",
    "FeaturedAnimals",
    "ImpactBand",
    "AdoptionStepsBand",
    "FeaturedStory",
    "HelpCards",
    "PartnerLogos",
    "TransparencyBand",
  ]
    .map((name) =>
      readFileSync(join(process.cwd(), `src/components/site/home/${name}.tsx`), "utf8"),
    )
    .join("\n");

describe("homepage review-safe presentation", () => {
  test("takes its canonical from the single public origin", () => {
    // Origins used to be restated per route - main hardcoded hkscda.com in
    // twenty-odd files, PR #60 rewrote them all to vercel.app. The value is
    // decision D-1; what this pins is that the page does not restate it.
    const homepage = source();
    expect(homepage).toContain("publicUrl(");
    expect(homepage).not.toContain("https://hkscda.com");
    expect(homepage).not.toContain("https://hkscda.vercel.app");
  });

  test("does not render unverified testimonials, social metrics, or payment accounts", () => {
    const homepage = source() + homeModules();

    expect(homepage).not.toContain("SocialProof");
    expect(homepage).not.toContain("VolunteerCarousel");
    expect(homepage).not.toContain("SocialWall");
    expect(homepage).not.toContain("BestRescue");
    expect(homepage).not.toContain("8727588");
    expect(homepage).not.toContain("124-511320-838");
    expect(homepage).not.toContain("012-351-1-025023-2");
    expect(homepage).not.toContain("PayMe Business");
    expect(homepage).not.toContain("PayPal / GIVE.asia");
    expect(homepage).not.toContain("HK$100");
    expect(homepage).not.toContain("每年救助超過");
  });

  test("replaces promotional claims with current-route handoffs", () => {
    const homepage = homeModules();

    for (const route of [
      "/stories",
      "/report/adoption",
      "/report/audit",
      "/volunteer",
      "/donate",
      "/animals/cat",
      "/animals/dog",
      "/sponsors",
      "/adoption/instructions",
    ]) {
      expect(homepage).toContain(`"${route}"`);
    }
  });

  test("states the registration identity from the brand constants, never inline", () => {
    // Two surfaces quote the charity file number; both must read the same source.
    const modules = homeModules();
    expect(modules).toContain("brand.org.charityFileNumber");
    expect(modules).toContain("brand.org.afcdLicenceNumber");
    expect(modules).not.toContain("91/14493");
    expect(modules).not.toContain("ORG-00041");
  });

  test("shows the published adoption totals even when current counts are unavailable", () => {
    const html = renderToStaticMarkup(createElement(ImpactBand, { items: [], asOf: null }));
    expect(html).toMatch(/已領養貓貓<\/dt><dd>.*?>5,356<\/span>/);
    expect(html).toMatch(/已領養狗狗<\/dt><dd>.*?>1,926<\/span>/);
    expect(html).toContain("累計領養數字來自協會原有網站");
    expect(html).toContain("即時待領養數字暫未發佈");
  });

  test("dates the current waiting counts and avoids a duplicate adoption total", () => {
    const asOf = "2026-11-22T02:00:00+08:00";
    const html = renderToStaticMarkup(
      createElement(ImpactBand, {
        asOf,
        items: [
          { label: "待領養貓貓", value: 86, asOf },
          { label: "已領養貓貓", value: 12, asOf },
        ],
      }),
    );
    expect(html).toMatch(/待領養貓貓<\/dt><dd>.*?>86<\/span>/);
    expect(html).toContain("待領養數字截至");
    expect(html.match(/已領養貓貓/g)).toHaveLength(1);
  });

  test("includes the association’s trusted partner logos", () => {
    expect(source()).toContain("<TrustedPartners logos={partnerLogos} />");
    expect(homeModules()).toContain("鳴謝及信賴伙伴");
    expect(originalPartnerLogos).toHaveLength(7);
    for (const { url } of originalPartnerLogos) {
      expect(readFileSync(join(process.cwd(), "public", url)).length).toBeGreaterThan(0);
    }
    expect(renderToStaticMarkup(createElement(TrustedPartners, { logos: [] }))).toBe("");
  });
});
