import type { PublicStorySummary } from "./publicStoriesPage.types";
import type { ContentDetail } from "./types";

type StoryDetailSources<T extends ContentDetail> = {
  getStory(slug: string): Promise<T | null>;
  getRelated(slug: string): Promise<PublicStorySummary[]>;
};

export function createStoryDetailReader<T extends ContentDetail>({
  getStory,
  getRelated,
}: StoryDetailSources<T>) {
  return async (slug: string) => {
    const content = await getStory(slug);
    if (!content) return null;
    const related = content.type === "rescue_story" ? await getRelated(slug).catch(() => []) : [];
    return { content, related };
  };
}
