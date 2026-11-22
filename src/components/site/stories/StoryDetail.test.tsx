import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { PublicStorySummary } from "../../../lib/content/publicStoriesPage.types";
import type { ContentDetail } from "../../../lib/content/types";

mock.module("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search,
    hash,
  }: {
    children: React.ReactNode;
    to: string;
    search?: Record<string, string>;
    hash?: string;
  }) => (
    <a href={`${to}${search ? `?${new URLSearchParams(search)}` : ""}${hash ? `#${hash}` : ""}`}>
      {children}
    </a>
  ),
}));

const content: ContentDetail = {
  id: "story-1",
  slug: "siu-bak-recovering",
  type: "rescue_story",
  title: "小白康復中",
  subtitle: null,
  summary: "小白正在接受照護。",
  body: "小白已完成首次治療。",
  coverMediaId: null,
  coverImageUrl: null,
  status: "published",
  publishedAt: "2026-01-01T00:00:00.000Z",
  ctaLabel: null,
  ctaUrl: null,
  seoTitle: null,
  seoDescription: null,
  ogTitle: null,
  ogDescription: null,
  storyProfile: {
    contentItemId: "story-1",
    animalType: "cat",
    publicStatus: "medical_care",
    rescueRegion: "灣仔",
    rescueDate: null,
    showOnMap: false,
    publicMapLabel: null,
    publicLat: null,
    publicLng: null,
    internalAddress: null,
    internalLocationNotes: null,
    isFeatured: true,
  },
  latestPublicUpdate: null,
  links: [],
  media: [],
  updates: [],
  socialCopies: [],
  notificationDrafts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const relatedStory: PublicStorySummary = {
  id: "story-2",
  slug: "mimi-adopted",
  type: "rescue_story",
  title: "咪咪已找到家",
  subtitle: null,
  summary: "咪咪已獲領養。",
  coverMediaId: null,
  coverImageUrl: null,
  status: "published",
  publishedAt: "2026-02-01T00:00:00.000Z",
  ctaLabel: null,
  ctaUrl: null,
  storyProfile: {
    contentItemId: "story-2",
    animalType: "cat",
    publicStatus: "adopted",
    rescueRegion: "沙田",
    rescueDate: null,
    showOnMap: false,
    publicMapLabel: null,
    publicLat: null,
    publicLng: null,
    isFeatured: false,
  },
  latestPublicUpdate: null,
  createdAt: "2026-02-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z",
};

describe("StoryDetail", () => {
  test("renders the exact medical donation action", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(<StoryDetail content={content} related={[]} />);

    expect(markup).toContain('href="/donate?purpose=medical"');
    expect(markup).toContain("支援醫療費用 ｜ 立即捐助");
    expect(markup).toContain("支持救援個案醫療");
    expect(markup).toContain("救援個案");
  });

  test("uses the content CTA and shows the animal type fact", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(
      <StoryDetail
        content={{ ...content, ctaLabel: "了解牠的故事", ctaUrl: "/sponsors" }}
        related={[]}
      />,
    );

    expect(markup).toContain("了解牠的故事");
    expect(markup).toContain('href="/sponsors"');
    expect(markup).toContain("支持這個個案");
    expect(markup).not.toContain("支持救援個案醫療");
    expect(markup).toContain("動物類型");
    expect(markup).toContain("貓");
  });

  test("wraps the hero in PublicPageFrame with one h1 and a status/region eyebrow", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(<StoryDetail content={content} related={[]} />);

    expect(markup).toContain("public-page");
    expect(markup.match(/<h1/g) ?? []).toHaveLength(1);
    expect(markup).toContain("小白康復中");
    expect(markup).toContain("醫療照護");
    expect(markup).toContain("灣仔");
    expect(markup).toContain("detail-breadcrumb");
  });

  test("renders a related stories section when there are related stories", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(<StoryDetail content={content} related={[relatedStory]} />);

    expect(markup).toContain("相關故事");
    expect(markup).toContain("咪咪已找到家");
  });

  test("shows active event arrangements and returns to the activity list without losing filters", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(
      <StoryDetail
        content={{
          ...content,
          type: "event",
          title: "狗狗尋家日",
          body: "下午 1 時至 5 時，D2 Place TWO 三樓 Q-pet。",
          coverImageUrl: "https://example.org/poster.jpg",
          effectiveFrom: "2020-01-01T00:00:00.000Z",
          effectiveUntil: "2999-01-01T00:00:00.000Z",
        }}
        related={[]}
        search={{ animalType: "dog", publicStatus: "rescued" }}
      />,
    );
    expect(markup).toContain('class="eyebrow">活動</p>');
    expect(markup).toContain("HKSCDA 活動圖片");
    expect(markup).toContain('href="#event-information">查看活動安排</a>');
    expect(markup).toContain('id="event-information"');
    expect(markup).toContain("D2 Place TWO 三樓 Q-pet");
    expect(markup).toContain('href="/stories?animalType=dog&amp;publicStatus=rescued#events"');
    expect(markup).not.toContain("救援個案");
    expect(markup).not.toContain("/donate?purpose=medical");
  });

  test("uses a published market link and falls back to contacting staff if no details exist", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const market = { ...content, type: "charity_market" as const, body: null };
    const markup = renderToStaticMarkup(
      <StoryDetail
        content={{
          ...market,
          ctaLabel: "查看市集主辦方資訊",
          ctaUrl: "https://example.org/market",
        }}
        related={[]}
      />,
    );
    expect(markup).toContain('class="eyebrow">慈善市集</p>');
    expect(markup).toContain('href="https://example.org/market">查看市集主辦方資訊</a>');
    expect(markup).not.toContain("/donate?purpose=medical");
    const fallback = renderToStaticMarkup(
      <StoryDetail
        content={{ ...market, ctaLabel: "壞連結", ctaUrl: "//example.org/market" }}
        related={[]}
      />,
    );
    expect(fallback).toContain('href="/help#contact">向職員查詢慈善市集安排</a>');
    expect(fallback).not.toContain("壞連結");
  });

  test.each(["event", "charity_market"] as const)(
    "marks expired %s ended without inviting an obsolete action",
    async (type) => {
      const { StoryDetail } = await import("./StoryDetail");
      const markup = renderToStaticMarkup(
        <StoryDetail
          content={{
            ...content,
            type,
            storyProfile: null,
            effectiveUntil: "2000-01-01T00:00:00.000Z",
            ctaLabel: "報名活動",
            ctaUrl: "/volunteer",
          }}
          related={[]}
        />,
      );
      expect(markup).toContain("已結束");
      expect(markup).toContain('href="/stories#events"');
      expect(markup).toContain("查看最新活動與義賣");
      expect(markup).not.toContain("報名活動");
      expect(markup).not.toContain("/donate?purpose=medical");
    },
  );

  test("uses a published report PDF as the report action", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(
      <StoryDetail
        content={{
          ...content,
          type: "report",
          title: "年度報告 2025–26",
          storyProfile: null,
          ctaUrl: "https://hkscda.com/reports/annual-2025-26.pdf?download=1",
        }}
        related={[]}
      />,
    );
    expect(markup).toContain('href="https://hkscda.com/reports/annual-2025-26.pdf?download=1"');
    expect(markup).toContain("查看報告");
    expect(markup).not.toContain("支持救援個案醫療");
  });

  test("omits the related stories section when there are none", async () => {
    const { StoryDetail } = await import("./StoryDetail");
    const markup = renderToStaticMarkup(<StoryDetail content={content} related={[]} />);

    expect(markup).not.toContain("相關故事");
  });
});
