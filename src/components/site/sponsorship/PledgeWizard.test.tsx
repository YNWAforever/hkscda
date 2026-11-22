import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortlistContext, type ShortlistContextValue } from "../ShortlistContext";
import type { ShortlistItem } from "../../../lib/publicAdoption/shortlist";
import type {
  SponsorshipLanguage,
  SponsorshipTermsAvailability,
} from "../../../lib/sponsorship/terms.functions";

mock.module("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const seededItem: ShortlistItem = {
  id: "sponsor-1",
  name: "小白",
  animalType: "sponsor",
  imageUrl: null,
  intent: "sponsorship",
  rank: 1,
};

const stubContext: ShortlistContextValue = {
  items: [seededItem],
  persistenceWarning: null,
  message: null,
  addItem: () => {},
  removeItem: () => {},
  clearMessage: () => {},
  clear: () => {},
  clearIntent: () => {},
  reorderAdoptions: () => {},
  findItem: () => undefined,
};

const approvedTerms: SponsorshipTermsAvailability = {
  status: "loaded",
  terms: {
    "zh-HK": {
      version: "a".repeat(64),
      title: "核准助養條款",
      documentUrl: "/zh-terms.pdf",
      documentDate: "2026-09-27T00:00:00Z",
    },
    en: {
      version: "b".repeat(64),
      title: "Approved sponsorship terms",
      documentUrl: "/en-terms.pdf",
      documentDate: "2026-09-27T00:00:00Z",
    },
  },
};

async function renderPledge(
  availability: SponsorshipTermsAvailability,
  language?: SponsorshipLanguage,
  context = stubContext,
) {
  const { PledgeWizard } = await import("./PledgeWizard");
  return renderToStaticMarkup(
    <ShortlistContext.Provider value={context}>
      <PledgeWizard
        initialAvailability={availability}
        initialLanguage={language}
        loadAvailability={async () => availability}
      />
    </ShortlistContext.Provider>,
  );
}

describe("PledgeWizard", () => {
  test("offers device-only draft saving as an unchecked choice", async () => {
    const markup = await renderPledge(approvedTerms);
    expect(markup).toContain("在此裝置保存");
    expect(markup).toMatch(/type="checkbox"[^>]*aria-label="在此裝置保存草稿"/);
    expect(markup).not.toMatch(/aria-label="在此裝置保存草稿"[^>]*checked/);
  });

  test("offers explicit later and proof-uploaded payment choices", async () => {
    const markup = await renderPledge(approvedTerms);
    expect(markup).toContain("稍後按核實安排付款");
    expect(markup).toContain("已付款，上載證明");
    expect(markup).toContain('type="radio"');
  });

  test("renders exactly one h1 in the main pledge form", async () => {
    const markup = await renderPledge(approvedTerms);

    expect(markup.match(/<h1/g) ?? []).toHaveLength(1);
    expect(markup).toContain("確認助養承諾");
  });

  test.each(["zh-HK", "en"] as const)(
    "shows staff and retry paths before any data entry for %s",
    async (language) => {
      const markup = await renderPledge(
        { status: "loaded", terms: { "zh-HK": null, en: null } },
        language,
      );
      expect(markup).toContain('href="mailto:info@hkscda.com"');
      expect(markup).toContain(language === "en" ? "Check terms again" : "重新查閱條款");
      expect(markup).toContain("English");
      expect(markup).not.toContain("<form");
      expect(markup).not.toContain("pledge-email");
      expect(markup).not.toContain(seededItem.name);
    },
  );

  test.each(["zh-HK", "en"] as const)(
    "renders only the requested published PDF alongside the selected animal for %s",
    async (language) => {
      const markup = await renderPledge(approvedTerms, language);
      expect(markup).toContain(seededItem.name);
      expect(markup).toContain("pledge-email");
      expect(markup).toContain(language === "en" ? "/en-terms.pdf" : "/zh-terms.pdf");
      expect(markup).not.toContain(language === "en" ? "/zh-terms.pdf" : "/en-terms.pdf");
      expect(markup).toMatch(/type="submit"[^>]*disabled/);
    },
  );

  test("distinguishes a temporary lookup failure from an empty shortlist", async () => {
    const markup = await renderPledge({ status: "error" }, "en", { ...stubContext, items: [] });
    expect(markup).toContain("Sponsorship terms could not be loaded");
    expect(markup).not.toContain("You have not selected any sponsor animals");
  });

  test("starts in English when only English terms are published", async () => {
    const markup = await renderPledge({
      status: "loaded",
      terms: { ...approvedTerms.terms, "zh-HK": null },
    });
    expect(markup).toContain("Confirm Your Sponsorship Pledge");
    expect(markup).toContain("/en-terms.pdf");
  });
});
