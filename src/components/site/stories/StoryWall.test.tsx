import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { ContentSummary } from "../../../lib/content/types";

mock.module("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    search: _search,
    to,
    ...props
  }: {
    children: React.ReactNode;
    params?: { slug?: string };
    search?: unknown;
    to: string;
  }) => (
    <a href={params?.slug ? to.replace("$slug", params.slug) : to} {...props}>
      {children}
    </a>
  ),
}));

const story: ContentSummary = {
  id: "story-1",
  slug: "siu-bak-recovering",
  type: "rescue_story",
  title: "小白康復中",
  subtitle: null,
  summary: "小白正在接受照護，精神一天比一天好。",
  coverMediaId: null,
  coverImageUrl: null,
  status: "published",
  publishedAt: "2026-01-01T00:00:00.000Z",
  ctaLabel: null,
  ctaUrl: null,
  storyProfile: {
    contentItemId: "story-1",
    animalType: "cat",
    publicStatus: "medical_care",
    rescueRegion: "灣仔",
    rescueDate: null,
    showOnMap: true,
    publicMapLabel: "灣仔一帶",
    publicLat: null,
    publicLng: null,
    internalAddress: null,
    internalLocationNotes: null,
    isFeatured: true,
  },
  latestPublicUpdate: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("StoryWall", () => {
  test("renders public rescue stories with status and region", async () => {
    const { StoryWall } = await import("./StoryWall");
    const markup = renderToStaticMarkup(
      <StoryWall stories={[story]} search={{}} onFilterChange={() => undefined} />,
    );

    expect(markup).not.toContain("page-hero-grid");
    expect(markup).toContain('href="/donate?purpose=medical"');
    expect(markup).toContain("支援醫療費用 ｜ 立即捐助");
    expect(markup.match(/purpose=medical/g)).toHaveLength(1);
    expect(markup).toContain("小白康復中");
    expect(markup).toContain("醫療照護");
    expect(markup).toContain("灣仔");
    expect(markup).not.toContain("card-dashed");
  });

  test("uses the content CTA and shows the animal-type chip", async () => {
    const { StoryWall } = await import("./StoryWall");
    const customStory: ContentSummary = {
      ...story,
      id: "story-2",
      slug: "mimi-needs-sponsors",
      ctaLabel: "了解牠的故事",
      ctaUrl: "/sponsors",
      storyProfile: { ...story.storyProfile!, animalType: "unknown" },
    };
    const markup = renderToStaticMarkup(
      <StoryWall stories={[customStory]} search={{}} onFilterChange={() => undefined} />,
    );

    expect(markup).toContain('href="/sponsors"');
    expect(markup).toContain("了解牠的故事");
    expect(markup).toContain("未知");
  });
});
