import { Link } from "@tanstack/react-router";
import { Cat, Dog, Filter, MapPin } from "lucide-react";
import { useMemo } from "react";

import type { PublicStorySearch } from "../../../lib/content/publicStorySearch";
import type { PublicStorySummary } from "../../../lib/content/publicStoriesPage.types";
import { animalStoryTypes, rescuePublicStatuses } from "../../../lib/content/types";
import {
  CONTENT_CARD_IMAGE_VARIANTS,
  publicImageSources,
  publicImageTransformsEnabled,
} from "../../../lib/animals/publicImageSources";
import { animalTypeLabel, filterStoryCards, publicStatusLabel, storyCta } from "./storyPublicLogic";

type StoryWallProps = {
  stories: PublicStorySummary[];
  search: PublicStorySearch;
  onFilterChange: (change: PublicStorySearch) => void;
};

export function StoryWall({ stories, search, onFilterChange }: StoryWallProps) {
  const regions = useMemo(
    () =>
      Array.from(
        new Set(
          stories
            .filter((story) => story.type === "rescue_story" && story.storyProfile)
            .map((story) => story.storyProfile?.rescueRegion)
            .filter((region): region is string => Boolean(region)),
        ),
      ).sort((a, b) => a.localeCompare(b, "zh-HK")),
    [stories],
  );

  const rescueRegion = regions.find((region) => region === search.rescueRegion);
  const filteredStories = filterStoryCards(stories, { ...search, rescueRegion });

  return (
    <section className="bg-[var(--color-surface)] px-4 py-10 sm:py-12">
      <div className="container-wide space-y-6">
        <div className="flex flex-wrap gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-2">
          <Filter className="mt-2 h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
          <select
            aria-label="動物類型"
            value={search.animalType ?? ""}
            onChange={(event) => {
              const value = event.currentTarget.value;
              onFilterChange({ animalType: animalStoryTypes.find((type) => type === value) });
            }}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">全部</option>
            {animalStoryTypes.map((animalType) => (
              <option key={animalType} value={animalType}>
                {animalTypeLabel(animalType)}
              </option>
            ))}
          </select>
          <select
            aria-label="公開狀態"
            value={search.publicStatus ?? ""}
            onChange={(event) => {
              const value = event.currentTarget.value;
              onFilterChange({
                publicStatus: rescuePublicStatuses.find((status) => status === value),
              });
            }}
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">全部狀態</option>
            {rescuePublicStatuses.map((status) => (
              <option key={status} value={status}>
                {publicStatusLabel(status)}
              </option>
            ))}
          </select>
          <select
            aria-label="救援區域"
            value={rescueRegion ?? ""}
            onChange={(event) =>
              onFilterChange({ rescueRegion: event.currentTarget.value || undefined })
            }
            className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)]"
          >
            <option value="">全部地區</option>
            {regions.map((region) => (
              <option key={region} value={region}>
                {region}
              </option>
            ))}
          </select>
        </div>

        {filteredStories.length === 0 ? (
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-8 text-center text-sm text-[var(--color-text-muted)]">
            暫時未有符合篩選的公開救援故事。
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredStories.map((story) => (
              <StoryCard key={story.id} story={story} search={search} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function StoryCard({
  story,
  search,
}: {
  story: PublicStorySummary;
  search?: PublicStorySearch;
}) {
  const profile = story.storyProfile;
  if (!profile) return null;
  const PlaceholderIcon = profile.animalType === "dog" ? Dog : Cat;
  const cta = storyCta(story);
  const env = typeof import.meta.env === "undefined" ? undefined : import.meta.env;
  const coverSources = story.coverImageUrl
    ? publicImageSources(
        story.coverImageUrl,
        env?.VITE_SUPABASE_URL,
        CONTENT_CARD_IMAGE_VARIANTS,
        "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw",
        { enabled: publicImageTransformsEnabled(env?.VITE_PUBLIC_IMAGE_TRANSFORMS) },
      )
    : null;

  return (
    <article className="rounded-md border border-[var(--color-border)] flex h-full flex-col overflow-hidden bg-[var(--color-surface)] transition hover:shadow-md">
      <Link to="/stories/$slug" params={{ slug: story.slug }} search={search} className="block">
        {story.coverImageUrl ? (
          <img
            src={story.coverImageUrl}
            srcSet={coverSources?.srcSet}
            sizes={coverSources?.sizes}
            alt={story.title}
            width={640}
            height={480}
            loading="lazy"
            decoding="async"
            className="aspect-[4/3] w-full object-cover"
          />
        ) : (
          <div className="flex aspect-[4/3] w-full items-center justify-center bg-[var(--color-primary-highlight)]">
            <PlaceholderIcon
              className="h-16 w-16 text-[var(--color-primary)] opacity-40"
              strokeWidth={1.2}
              aria-hidden="true"
            />
          </div>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-[var(--color-secondary)] px-3 py-1 text-xs font-bold text-white">
            {publicStatusLabel(profile.publicStatus)}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-offset)] px-3 py-1 text-xs font-bold text-[var(--color-text-muted)]">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {profile.rescueRegion}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-offset)] px-3 py-1 text-xs font-bold text-[var(--color-text-muted)]">
            {animalTypeLabel(profile.animalType)}
          </span>
        </div>
        <div>
          <h2 className="font-display text-xl font-bold leading-snug text-[var(--color-panel)]">
            <Link to="/stories/$slug" params={{ slug: story.slug }} search={search}>
              {story.title}
            </Link>
          </h2>
          {story.subtitle ? (
            <p className="mt-1 text-sm font-medium text-[var(--color-primary)]">{story.subtitle}</p>
          ) : null}
        </div>
        <p className="line-clamp-3 text-sm leading-6 text-[var(--color-text-muted)]">
          {story.summary}
        </p>
        {story.latestPublicUpdate ? (
          <p className="mt-auto rounded-md bg-[var(--color-surface-offset)] px-3 py-2 text-xs font-medium text-[var(--color-text-muted)]">
            最新：{story.latestPublicUpdate.title}
          </p>
        ) : null}
        <a href={cta.href} className="btn-primary mt-auto min-h-11 w-full text-sm!">
          {cta.label}
        </a>
      </div>
    </article>
  );
}
