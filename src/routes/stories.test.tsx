import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { PublicStoriesPageData } from "../lib/content/publicStoriesPage.server";

mock.module("../lib/content/publicStoriesPage.functions", () => ({
  getPublicStoriesPage: async () => data,
}));

mock.module("../lib/content/publicStory.functions", () => ({
  getPublicStory: async ({ data: { slug } }: { data: { slug: string } }) => {
    const item = data.items.find((entry) => entry.slug === slug);
    return item ? { ...item, body: "", media: [], updates: [] } : null;
  },
  getRelatedStories: async () => [],
}));

const { Route: storiesRoute } = await import("./stories");
const { Route: storyDetailRoute } = await import("./stories/$slug");

const data: PublicStoriesPageData = {
  items: [
    {
      id: "story-lucky",
      slug: "lucky",
      type: "rescue_story",
      title: "Lucky",
      subtitle: null,
      summary: "Lucky is recovering with patient care.",
      coverMediaId: null,
      coverImageUrl: null,
      status: "published",
      publishedAt: "2026-01-01T00:00:00.000Z",
      ctaLabel: null,
      ctaUrl: null,
      storyProfile: {
        contentItemId: "story-lucky",
        animalType: "dog",
        publicStatus: "medical_care",
        rescueRegion: "Central",
        rescueDate: null,
        showOnMap: false,
        publicMapLabel: null,
        publicLat: null,
        publicLng: null,
        isFeatured: true,
      },
      latestPublicUpdate: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  total: 1,
  points: [],
};

const rescueStory = data.items[0]!;
const closedStory = {
  ...rescueStory,
  id: "closed-cat",
  slug: "closed-cat",
  title: "Closed cat case",
  summary: "The case is now closed.",
  storyProfile: {
    ...rescueStory.storyProfile!,
    contentItemId: "closed-cat",
    animalType: "cat" as const,
    publicStatus: "closed" as const,
    rescueRegion: "荃灣",
  },
};
const report = {
  ...rescueStory,
  id: "annual-report",
  slug: "hkscda-annual-report-2025-26",
  type: "report" as const,
  title: "年度報告 2025–26",
  summary: "協會年度工作摘要。",
  ctaLabel: null,
  ctaUrl: null,
  storyProfile: null,
};

data.items.push(closedStory, report);
data.total = data.items.length;

function routerAt(path: string) {
  const root = createRootRoute();
  const storiesOptions = {
    id: "/stories",
    path: "/stories",
    getParentRoute: () => root,
    component: storiesRoute.options.component,
  };
  const detailOptions = {
    id: "/$slug",
    path: "/$slug",
    getParentRoute: () => storiesRoute,
    component: storyDetailRoute.options.component,
  };
  storiesRoute.update(storiesOptions);
  storyDetailRoute.update(detailOptions);
  return createRouter({
    routeTree: root.addChildren([storiesRoute.addChildren([storyDetailRoute])]),
    history: createMemoryHistory({ initialEntries: [path] }),
    origin: "http://local.invalid",
    isServer: false,
  });
}

async function renderStories(path = "/stories") {
  const router = routerAt(path);
  await router.load();
  return renderRoute(router);
}

function renderRoute(router: ReturnType<typeof routerAt>) {
  const startTransition = router.startTransition;
  try {
    return renderToStaticMarkup(<RouterProvider router={router} />);
  } finally {
    // Static rendering never mounts the client's transition effects.
    router.startTransition = startTransition;
  }
}

describe("stories route", () => {
  test("delegates loading once", async () => {
    const { createStoriesLoader } = await import("./stories");
    let calls = 0;
    const loader = createStoriesLoader(async () => {
      calls += 1;
      return data;
    });

    expect(await loader()).toBe(data);
    expect(calls).toBe(1);
  });

  test("renders loader stories into SSR markup", async () => {
    const markup = await renderStories();

    expect(markup).toContain("Lucky");
    expect(markup).toContain("/stories/lucky");
  });

  test("renders only the Traditional Chinese load error", async () => {
    const { StoriesLoadError } = await import("./stories");
    const markup = renderToStaticMarkup(<StoriesLoadError />);
    const visibleText = markup.replace(/<[^>]*>/g, "");
    const providerDetail = "SupabaseError: connection refused";

    // Intent unchanged: Traditional Chinese only, and never the provider's own
    // words. The panel gained a heading and a retry action, so the assertion is
    // on what the text may and may not contain rather than on one exact string.
    expect(visibleText).toContain("暫時未能載入故事");
    expect(markup).not.toContain(providerDetail);
    expect(markup).not.toContain("Supabase");
    expect(visibleText).not.toMatch(/[A-Za-z]{4,}/);

    // A degraded page still needs exactly one h1 - the previous panel had none.
    expect(markup.match(/<h1/g) ?? []).toHaveLength(1);
    expect(markup).toContain('role="alert"');
  });

  test("uses rescue-case metadata and medical donation actions", async () => {
    const markup = await renderStories();
    const head = readFileSync(join(process.cwd(), "src/routes/stories.tsx"), "utf8");

    expect(markup).toContain("救援個案");
    expect(markup).toContain("支援醫療費用 ｜ 立即捐助");
    expect(head).toContain("救援個案");
  });

  test("wraps the page content in a single PublicPageFrame hero", async () => {
    const markup = await renderStories();

    expect(markup).toContain("public-page");
    expect(markup).toContain('id="page-title"');
    expect(markup.match(/<h1/g) ?? []).toHaveLength(1);
    expect(markup).toContain("暫時沒有公開地圖故事。");
    expect(markup).toContain("年度報告 2025–26");
  });

  test("applies URL filters independently and exposes every public status", async () => {
    const markup = await renderStories(
      "/stories?animalType=bad&publicStatus=closed&rescueRegion=%5B0%5D",
    );

    expect(markup).toContain("Closed cat case");
    expect(markup).not.toContain("Lucky");
    expect(markup).toContain('value="closed" selected=""');
    for (const status of ["rescued", "foster_recovery", "closed"]) {
      expect(markup).toContain(`value="${status}"`);
    }
  });

  test("carries filters through story links and restores each listing in browser history", async () => {
    const router = routerAt("/stories");
    const markup = () => renderRoute(router);
    await router.load();
    expect(markup()).toContain("Closed cat case");
    expect(markup()).toContain("Lucky");

    router.history.push(
      router.buildLocation({
        to: "/stories",
        search: { animalType: "cat", publicStatus: "closed", rescueRegion: "荃灣" },
      }).href,
    );
    await router.load();
    const storyHref =
      "/stories/closed-cat?animalType=cat&amp;publicStatus=closed&amp;rescueRegion=%E8%8D%83%E7%81%A3";
    expect(markup()).toContain(storyHref);
    expect(markup()).not.toContain("Lucky");

    router.history.push(storyHref.replaceAll("&amp;", "&"));
    await router.load();
    expect(markup()).toContain(
      'href="/stories?animalType=cat&amp;publicStatus=closed&amp;rescueRegion=%E8%8D%83%E7%81%A3"',
    );
    expect(markup()).not.toContain("活動、義賣與報告");

    router.history.back();
    await router.load();
    expect(markup()).toContain('value="closed" selected=""');
    expect(markup()).not.toContain("Lucky");

    router.history.back();
    await router.load();
    expect(markup()).toContain("Lucky");

    router.history.forward();
    await router.load();
    expect(markup()).not.toContain("Lucky");
  });

  test("labels an annual report and links the report index from its detail route", async () => {
    const markup = await renderStories(`/stories/${report.slug}`);
    expect(markup).toContain("年度報告 2025–26");
    expect(markup).toContain("返回故事與報告");
    expect(markup).toContain('href="/report/audit"');
    expect(markup).not.toContain("救援個案");
    expect(markup).not.toContain("/donate?purpose=medical");
  });
});
