import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";

import type { HelpFaq, HelpLanguage } from "../lib/help/faq";
import { withSponsorshipAvailability } from "../lib/help/sponsorshipFaqs";
import { helpSponsorshipTermsQueryOptions } from "../lib/help/usePublicFaqs";
import { HelpFaqDirectory, Route } from "./help";
import { HelpSearch } from "../components/site/help/HelpSearch";

const testFaqs: HelpFaq[] = [
  {
    id: "sponsorship-how-it-works",
    category: "sponsorship",
    question: { "zh-HK": "助養運作方式是什麼？", en: "How does sponsorship work?" },
    answer: { "zh-HK": "答案", en: "Answer" },
    keywords: { "zh-HK": ["助養"], en: ["sponsor"] },
  },
  {
    id: "adoption-apply",
    category: "adoption",
    question: { "zh-HK": "我要怎樣申請領養？", en: "How do I apply to adopt a cat or dog?" },
    answer: { "zh-HK": "答案", en: "Answer" },
    keywords: { "zh-HK": ["領養"], en: ["adopt"] },
  },
];

describe("HelpFaqDirectory", () => {
  test("renders every provided FAQ entry for browsing", () => {
    const markup = renderToStaticMarkup(
      <>
        <HelpSearch language="zh-HK" faqs={testFaqs} surface="page" />
        <HelpFaqDirectory language="zh-HK" faqs={testFaqs} />
      </>,
    );

    expect(markup).toContain('aria-label="搜尋常見問題"');

    for (const faq of testFaqs) {
      expect(markup).toContain(faq.question["zh-HK"]);
    }
  });

  test("renders nothing for a category with no active entries", () => {
    const markup = renderToStaticMarkup(<HelpFaqDirectory language="zh-HK" faqs={[]} />);
    expect(markup.match(/0 條/g)).toHaveLength(5);
    expect(markup).not.toContain("<article");
  });
});
const startSponsorshipFaq: HelpFaq = {
  id: "2635bcb9-20de-4827-a57a-93365c1ef36e",
  category: "sponsorship",
  question: { "zh-HK": "我想開始助養，下一步要怎麼做？", en: "How can I start sponsoring?" },
  answer: { "zh-HK": "請填寫本會的助養申請表。", en: "Fill in our sponsorship application." },
  keywords: { "zh-HK": ["助養"], en: ["sponsorship"] },
  cta: {
    href: "/sponsors/pledge",
    label: { "zh-HK": "前往助養申請", en: "Go to sponsorship form" },
    analyticsAction: "start_sponsorship_pledge",
  },
};

const publishedTerms = {
  version: "a".repeat(64),
  title: "Sponsorship terms",
  documentUrl: "/terms.pdf",
  documentDate: "2026-11-01",
};

function renderHelpSurfaces(language: HelpLanguage, faqs: HelpFaq[]) {
  return renderToStaticMarkup(
    <>
      <HelpSearch language={language} faqs={faqs} surface="page" />
      <HelpFaqDirectory language={language} faqs={faqs} />
      <HelpSearch language={language} faqs={faqs} surface="widget" compact />
    </>,
  );
}

describe("Visitor help surfaces", () => {
  test.each(["zh-HK", "en"] as const)(
    "uses published answers in the %s popular list",
    (language) => {
      const localizedHeading = language === "en" ? "Popular questions" : "常見問題</p>";
      // The original IDs are UUIDs in CMS. An action can identify a featured answer,
      // and the first published entry in a topic also works if the CMS action is absent.
      const published = [testFaqs[0], startSponsorshipFaq, testFaqs[1]];
      const cardMarkup = renderToStaticMarkup(
        <HelpSearch language={language} faqs={published} surface="page" />,
      );
      expect(cardMarkup).toContain(localizedHeading);
      expect(cardMarkup).toContain(startSponsorshipFaq.question[language]);
      expect(cardMarkup).toContain(testFaqs[1].question[language]);
      expect(cardMarkup).not.toContain(testFaqs[0].question[language]);

      const emptyMarkup = renderToStaticMarkup(
        <HelpSearch language={language} faqs={[]} surface="page" />,
      );
      expect(emptyMarkup).not.toContain(localizedHeading);
    },
  );

  test("refreshing terms changes the guidance in the FAQ page and compact widget per language", async () => {
    const faqs = [startSponsorshipFaq];
    const queryClient = new QueryClient();
    const termsQuery = helpSponsorshipTermsQueryOptions();
    const initial = await queryClient.fetchQuery({
      ...termsQuery,
      queryFn: async () => ({
        status: "loaded" as const,
        terms: { "zh-HK": publishedTerms, en: null },
      }),
    });
    const chinese = renderHelpSurfaces(
      "zh-HK",
      withSponsorshipAvailability(faqs, "zh-HK", initial),
    );
    const english = renderHelpSurfaces("en", withSponsorshipAvailability(faqs, "en", initial));
    expect(chinese.match(/href="\/sponsors\/pledge"/g)).toHaveLength(3);
    expect(chinese).toContain(startSponsorshipFaq.answer["zh-HK"]);
    expect(english.match(/href="mailto:info@hkscda.com"/g)).toHaveLength(3);
    expect(english).toContain("Online sponsorship is currently unavailable");
    expect(english).not.toContain(startSponsorshipFaq.answer.en);

    const refreshed = await queryClient.fetchQuery({
      ...termsQuery,
      queryFn: async () => ({
        status: "loaded" as const,
        terms: { "zh-HK": null, en: publishedTerms },
      }),
    });
    const refreshedChinese = renderHelpSurfaces(
      "zh-HK",
      withSponsorshipAvailability(faqs, "zh-HK", refreshed),
    );
    const refreshedEnglish = renderHelpSurfaces(
      "en",
      withSponsorshipAvailability(faqs, "en", refreshed),
    );
    expect(refreshedChinese.match(/href="mailto:info@hkscda.com"/g)).toHaveLength(3);
    expect(refreshedChinese).toContain("網上助養暫未開放");
    expect(refreshedEnglish.match(/href="\/sponsors\/pledge\?lang=en"/g)).toHaveLength(3);
    expect(refreshedEnglish).toContain(startSponsorshipFaq.answer.en);
  });

  test("offers staff contact when terms cannot be checked and preserves other CMS answers", () => {
    const faqs = [startSponsorshipFaq, ...testFaqs];
    const shown = withSponsorshipAvailability(faqs, "en", { status: "error" });
    expect(shown[0].answer.en).toContain("confirm the current sponsorship arrangements");
    expect(shown[0].cta?.href).toBe("mailto:info@hkscda.com");
    expect(shown.slice(1)).toEqual(testFaqs);
    expect(faqs[0]).toBe(startSponsorshipFaq);
  });
});

describe("Help route data boundary", () => {
  test("renders serialized loader FAQs when the browser query cache starts empty", async () => {
    const termsAvailability = { status: "loaded", terms: { "zh-HK": null, en: null } };
    const serverQueryClient = {
      ensureQueryData: async () => testFaqs,
      fetchQuery: async () => termsAvailability,
    };
    const loader = Route.options.loader;
    if (typeof loader !== "function") throw new Error("Help route loader is required");

    const loaderFaqs = await loader({
      context: { queryClient: serverQueryClient },
    } as never);
    expect(loaderFaqs).toEqual({ faqs: testFaqs, termsAvailability });

    const originalUseLoaderData = Route.useLoaderData;
    const originalUseSearch = Route.useSearch;
    Object.defineProperty(Route, "useLoaderData", {
      configurable: true,
      value: () => loaderFaqs,
    });
    Object.defineProperty(Route, "useSearch", {
      configurable: true,
      value: () => ({}),
    });

    try {
      const browserQueryClient = new QueryClient();
      expect(browserQueryClient.getQueryData(["public-faqs"])).toBeUndefined();

      const Component = Route.options.component;
      if (!Component) throw new Error("Help route component is required");
      const router = createRouter({
        routeTree: createRootRoute(),
        history: createMemoryHistory({ initialEntries: ["/help"] }),
      });
      const markup = renderToStaticMarkup(
        <RouterContextProvider router={router}>
          <QueryClientProvider client={browserQueryClient}>
            <Component />
          </QueryClientProvider>
        </RouterContextProvider>,
      );

      expect(markup.match(/<h1/g)).toHaveLength(1);
      expect(markup).toContain("有問題？先在這裡找答案");
      expect(markup).toContain("2 條已審批答案");
      expect(markup).toContain(testFaqs[0].question["zh-HK"]);
      expect(markup).toContain(testFaqs[1].question["zh-HK"]);
    } finally {
      Object.defineProperty(Route, "useLoaderData", {
        configurable: true,
        value: originalUseLoaderData,
      });
      Object.defineProperty(Route, "useSearch", {
        configurable: true,
        value: originalUseSearch,
      });
    }
  });
});
