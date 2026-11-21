import { createServerFn } from "@tanstack/react-start";
import { publicStorySlugInputSchema } from "./schemas";
import { storyVideoUrls } from "./storyEditorial";
import { parseSocialVideo } from "./socialVideo";

export const getPublicStory = createServerFn({ method: "GET" })
  .inputValidator(publicStorySlugInputSchema)
  .handler(async ({ data }) => {
    const [
      { createSupabaseContentRepository },
      { createContentService },
      { createSupabaseServiceClient },
      { getAppUrl },
      { listAnimalsForStory },
    ] = await Promise.all([
      import("./repository.server"),
      import("./service"),
      import("../donations/supabase.server"),
      import("../appUrl.server"),
      import("./storyConnections.repository.server"),
    ]);
    const supabase = createSupabaseServiceClient();
    const service = createContentService({
      repo: createSupabaseContentRepository(supabase),
      publicBaseUrl: getAppUrl(),
    });
    const content = await service.getPublicContentBySlug(data.slug);
    if (!content) return null;
    const animalLinks =
      content.type === "rescue_story"
        ? await listAnimalsForStory(supabase, content).catch(() => [])
        : [];
    const videos = (storyVideoUrls[content.slug] ?? []).flatMap((url) => {
      const video = parseSocialVideo(url);
      return video ? [video] : [];
    });
    return { ...content, animalLinks, videos };
  });

export const getRelatedStories = createServerFn({ method: "GET" })
  .inputValidator(publicStorySlugInputSchema)
  .handler(async ({ data }) => {
    const { loadRelatedStories } = await import("./publicStoriesPage.server");
    return loadRelatedStories(data.slug);
  });
