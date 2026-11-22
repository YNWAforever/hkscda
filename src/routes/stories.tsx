import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { ownPageHead, pageHead, type HeadMatchContext } from "@/lib/pageHead";
import { resilientPublicLoader } from "../lib/routing/resilientLoader";
import { PublicPageFrame } from "../components/site/PublicPageFrame";
import { PublicStateShell } from "../components/site/PublicStateShell";

import { RescueMap } from "../components/site/stories/RescueMap";
import { StoryContentGrid } from "../components/site/stories/StoryContentGrid";
import { StoryWall } from "../components/site/stories/StoryWall";
import { getPublicStoriesPage } from "../lib/content/publicStoriesPage.functions";
import type { PublicStoriesPageData } from "../lib/content/publicStoriesPage.server";
import { publicStorySearchSchema, type PublicStorySearch } from "../lib/content/publicStorySearch";
import { searchValidator } from "../lib/searchValidator";

type StoriesLoader = () => Promise<PublicStoriesPageData>;

export function createStoriesLoader(load: StoriesLoader) {
  return () => load();
}

const loadStories = createStoriesLoader(() => getPublicStoriesPage());

export const Route = createFileRoute("/stories")({
  validateSearch: searchValidator(publicStorySearchSchema),
  loader: resilientPublicLoader(loadStories),
  errorComponent: StoriesLoadError,
  head: (ctx: HeadMatchContext) =>
    ownPageHead(
      ctx,
      pageHead({
        title: "救援個案",
        description: "瀏覽香港拯救貓狗協會公開救援個案、區域救援地圖、活動、義賣與報告。",
        shareDescription: "追蹤貓狗救援、康復、領養與協會活動報告。",
        path: "/stories",
      }),
    ),
  component: StoriesPage,
});

export function StoriesPage() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  if (pathname.startsWith("/stories/")) {
    return <Outlet />;
  }

  return <StoriesPageBody />;
}

function StoriesPageBody() {
  const result = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  if (result.status === "error") return <StoriesLoadError />;

  return (
    <StoriesPageContent
      data={result.data}
      search={search}
      onFilterChange={(change) => {
        void navigate({
          to: "/stories",
          search: (previous) => ({ ...previous, ...change }),
          resetScroll: false,
        });
      }}
    />
  );
}

export function StoriesPageContent({
  data,
  search,
  onFilterChange,
}: {
  data: PublicStoriesPageData;
  search: PublicStorySearch;
  onFilterChange: (change: PublicStorySearch) => void;
}) {
  return (
    <PublicPageFrame
      eyebrow="救援個案"
      title="正在康復、等待家庭的故事"
      description="追蹤正在康復、等待家庭或已展開新生活的貓狗故事。位置只顯示公開安全區域。"
    >
      <StoryWall stories={data.items} search={search} onFilterChange={onFilterChange} />
      <RescueMap points={data.points} search={search} />
      <StoryContentGrid items={data.items} search={search} />
    </PublicPageFrame>
  );
}

export function StoriesLoadError() {
  // A page still needs exactly one h1 when it degrades. The previous panel was a
  // bare paragraph, so an unavailable story library rendered a headingless
  // document - which the brand verifier reports and screen readers land badly on.
  return (
    <main>
      <PublicStateShell
        role="alert"
        title="暫時未能載入故事"
        description="系統未能取得救援故事，請稍後再試。"
        action={
          <a href="/stories" className="btn-primary min-h-11 px-5">
            重新載入
          </a>
        }
      />
    </main>
  );
}
