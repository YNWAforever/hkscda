import { Link } from "@tanstack/react-router";
import { CalendarDays, FileText, Heart } from "lucide-react";

import type { PublicStorySearch } from "../../../lib/content/publicStorySearch";
import type { PublicStorySummary } from "../../../lib/content/publicStoriesPage.types";
import type { ContentDetail } from "../../../lib/content/types";
import type { SocialVideo } from "../../../lib/content/socialVideo";
import type { StoryAnimalLink } from "../../../lib/content/storyConnections";
import {
  CONTENT_CARD_IMAGE_VARIANTS,
  CONTENT_GALLERY_IMAGE_VARIANTS,
  publicImageSources,
  publicImageTransformsEnabled,
  publicImageUrl,
} from "../../../lib/animals/publicImageSources";
import { PublicPageFrame } from "../PublicPageFrame";
import { publicContentState } from "../../../lib/content/publicationEligibility";
import { StoryCard } from "./StoryWall";
import { StoryVideos } from "./StoryVideos";
import {
  animalTypeLabel,
  eventTypeLabel,
  EVENTS_SECTION_ID,
  EVENT_INFORMATION_ID,
  publishedContentAction,
  publicStatusLabel,
  reportAction,
  storyCta,
} from "./storyPublicLogic";

type StoryDetailProps = {
  content: ContentDetail & { animalLinks?: StoryAnimalLink[]; videos?: SocialVideo[] };
  related: PublicStorySummary[];
  search?: PublicStorySearch;
  readOnly?: boolean;
};

/**
 * Uses PublicPageFrame rather than PublicDetailFrame: the original hero here
 * puts the cover photo beside the title/summary, matching PublicPageFrame's
 * hero shape, not PublicDetailFrame's photo-in-main-column layout. The
 * breadcrumb reuses PublicDetailFrame's .detail-breadcrumb chrome for visual
 * consistency with the animal/sponsor detail pages, even though the rest of
 * the frame is PublicPageFrame's.
 */
export function StoryDetail({ content, related, search, readOnly = false }: StoryDetailProps) {
  const isReport = content.type === "report";
  const eventLabel = eventTypeLabel(content.type);
  const env = typeof import.meta.env === "undefined" ? undefined : import.meta.env;
  const transformsEnabled = publicImageTransformsEnabled(env?.VITE_PUBLIC_IMAGE_TRANSFORMS);
  const coverSources = content.coverImageUrl
    ? publicImageSources(
        content.coverImageUrl,
        env?.VITE_SUPABASE_URL,
        CONTENT_CARD_IMAGE_VARIANTS,
        "(max-width: 652px) calc(100vw - 32px), (max-width: 900px) 620px, 486px",
        { enabled: transformsEnabled },
      )
    : null;
  const videoPoster = content.coverImageUrl
    ? publicImageUrl(
        content.coverImageUrl,
        env?.VITE_SUPABASE_URL,
        { width: 960, height: 540 },
        { enabled: transformsEnabled },
      )
    : undefined;
  const endedEvent = !!eventLabel && publicContentState(content, new Date()) === "ended";
  const profile = content.type === "rescue_story" ? content.storyProfile : null;
  const publicUpdates = content.updates.filter((update) => update.visibility === "public");
  const gallery = content.media.filter((media) => !media.isCover).slice(0, 6);
  const cta = isReport ? reportAction(content.ctaUrl) : storyCta(content);
  const hasCustomCta = cta.href !== "/donate?purpose=medical";
  const hasAside = !eventLabel || endedEvent || Boolean(content.animalLinks?.length);
  const eventAction =
    eventLabel && !endedEvent
      ? (publishedContentAction(content) ??
        (content.body?.trim()
          ? { href: `#${EVENT_INFORMATION_ID}`, label: `查看${eventLabel}安排` }
          : { href: "/help#contact", label: `向職員查詢${eventLabel}安排` }))
      : null;
  const eyebrow = eventLabel
    ? endedEvent
      ? `${eventLabel}已結束`
      : eventLabel
    : isReport
      ? "報告"
      : profile
        ? [publicStatusLabel(profile.publicStatus), profile.publicMapLabel ?? profile.rescueRegion]
            .filter(Boolean)
            .join(" · ")
        : "救援個案";

  return (
    <PublicPageFrame
      eyebrow={eyebrow}
      title={content.title}
      description={content.subtitle ? `${content.subtitle} — ${content.summary}` : content.summary}
      actions={eventAction ? [eventAction] : undefined}
      readOnly={readOnly}
      image={content.coverImageUrl ?? undefined}
      imageSrcSet={coverSources?.srcSet}
      imageAlt={content.media.find((media) => media.isCover)?.altText || content.title}
      imageCaption={
        eventLabel ? `HKSCDA ${eventLabel}圖片` : isReport ? "HKSCDA 報告圖片" : undefined
      }
    >
      {!readOnly && (
        <div className="public-container detail-breadcrumb">
          <Link to="/stories" search={search} hash={eventLabel ? EVENTS_SECTION_ID : undefined}>
            {eventLabel ? "← 返回活動與義賣" : isReport ? "← 返回故事與報告" : "← 返回救援個案"}
          </Link>
        </div>
      )}

      <section className="section">
        <div
          className={`public-container grid gap-8${hasAside ? " lg:grid-cols-[minmax(0,1fr)_320px]" : ""}`}
        >
          <div className="space-y-8">
            {content.body ? (
              <div
                id={eventLabel ? EVENT_INFORMATION_ID : undefined}
                tabIndex={eventLabel ? -1 : undefined}
                className="prose prose-neutral max-w-none scroll-mt-4 rounded-md bg-[var(--color-surface-offset)] p-6 text-[var(--color-text)]"
              >
                {eventLabel ? (
                  <h2 className="font-display text-2xl font-bold text-[var(--color-panel)]">
                    {endedEvent ? `${eventLabel}記錄` : `${eventLabel}安排`}
                  </h2>
                ) : null}
                {content.body.split(/\n{2,}/).map((paragraph) => (
                  <p key={paragraph} className="leading-8">
                    {paragraph}
                  </p>
                ))}
              </div>
            ) : null}

            {!readOnly && (
              <StoryVideos
                videos={content.videos ?? []}
                storyTitle={content.title}
                poster={videoPoster ?? null}
              />
            )}

            {gallery.length > 0 ? (
              <div>
                <h2 className="font-display text-2xl font-bold text-[var(--color-panel)]">
                  {eventLabel ? `${eventLabel}相片` : "相片記錄"}
                </h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {gallery.map((media) => {
                    const gallerySources = publicImageSources(
                      media.url,
                      env?.VITE_SUPABASE_URL,
                      CONTENT_GALLERY_IMAGE_VARIANTS,
                      "(max-width: 640px) 100vw, 50vw",
                      { enabled: transformsEnabled },
                    );
                    return (
                      <figure
                        key={media.id}
                        className="overflow-hidden rounded-md bg-[var(--color-surface-offset)]"
                      >
                        <img
                          src={media.url}
                          srcSet={gallerySources?.srcSet}
                          sizes={gallerySources?.sizes}
                          alt={media.altText}
                          width={960}
                          height={720}
                          loading="lazy"
                          decoding="async"
                          className="aspect-[4/3] w-full object-cover"
                        />
                        {media.caption ? (
                          <figcaption className="px-4 py-3 text-sm text-[var(--color-text-muted)]">
                            {media.caption}
                          </figcaption>
                        ) : null}
                      </figure>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div>
              <h2 className="font-display text-2xl font-bold text-[var(--color-panel)]">
                公開更新
              </h2>
              <div className="mt-4 space-y-3">
                {publicUpdates.length === 0 ? (
                  <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5 text-sm text-[var(--color-text-muted)]">
                    暫時未有公開更新。
                  </p>
                ) : (
                  publicUpdates.map((update) => (
                    <div
                      key={update.id}
                      className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
                    >
                      <div className="text-xs font-bold text-[var(--color-primary)]">
                        {new Date(update.occurredAt).toLocaleDateString("zh-HK", {
                          dateStyle: "medium",
                        })}
                      </div>
                      <h3 className="mt-1 font-display text-xl font-bold text-[var(--color-panel)]">
                        {update.title}
                      </h3>
                      {update.body ? (
                        <p className="mt-2 text-sm leading-7 text-[var(--color-text-muted)]">
                          {update.body}
                        </p>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <aside className="space-y-4" hidden={!hasAside}>
            {!readOnly && content.animalLinks?.length ? (
              <section
                aria-labelledby="linked-animals-heading"
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5"
              >
                <h2
                  id="linked-animals-heading"
                  className="font-display text-xl font-bold text-[var(--color-panel)]"
                >
                  認識牠
                </h2>
                <ul className="mt-2 space-y-1">
                  {content.animalLinks.map((animal) => (
                    <li key={animal.href}>
                      <a
                        href={animal.href}
                        className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary)] underline underline-offset-4"
                      >
                        {animal.name}的{animal.sponsorship ? "助養" : "領養"}資料
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {profile ? (
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5">
                <h2 className="font-display text-xl font-bold text-[var(--color-panel)]">
                  救援概況
                </h2>
                <dl className="mt-4 space-y-3 text-sm">
                  <div>
                    <dt className="font-bold text-[var(--color-text)]">動物類型</dt>
                    <dd className="mt-1 text-[var(--color-text-muted)]">
                      {animalTypeLabel(profile.animalType)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-bold text-[var(--color-text)]">公開區域</dt>
                    <dd className="mt-1 text-[var(--color-text-muted)]">{profile.rescueRegion}</dd>
                  </div>
                  {profile.publicMapLabel ? (
                    <div>
                      <dt className="font-bold text-[var(--color-text)]">地圖標籤</dt>
                      <dd className="mt-1 text-[var(--color-text-muted)]">
                        {profile.publicMapLabel}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="font-bold text-[var(--color-text)]">狀態</dt>
                    <dd className="mt-1 text-[var(--color-text-muted)]">
                      {publicStatusLabel(profile.publicStatus)}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            {isReport ? (
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5">
                <FileText className="h-6 w-6 text-[var(--color-primary)]" aria-hidden="true" />
                <h2 className="mt-3 font-display text-2xl font-bold text-[var(--color-panel)]">
                  報告資料
                </h2>
                {readOnly ? (
                  <p className="mt-4">{cta.label}</p>
                ) : (
                  <a href={cta.href} className="btn-primary mt-4 min-h-11 w-full text-sm!">
                    {cta.label}
                  </a>
                )}
              </div>
            ) : eventLabel ? (
              endedEvent ? (
                <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5 text-[var(--color-panel)]">
                  <CalendarDays
                    className="h-6 w-6 text-[var(--color-primary)]"
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 text-xl font-bold">已結束</h2>
                  {!readOnly && (
                    <Link
                      to="/stories"
                      search={search}
                      hash={EVENTS_SECTION_ID}
                      className="btn-primary mt-4 min-h-11 w-full text-sm!"
                    >
                      查看最新活動與義賣
                    </Link>
                  )}
                </div>
              ) : null
            ) : (
              <div className="rounded-md bg-[var(--color-panel)] p-5 text-white shadow-soft">
                <Heart className="h-6 w-6 text-[var(--color-secondary)]" aria-hidden="true" />
                <h2 className="mt-3 font-display text-2xl font-bold">
                  {hasCustomCta ? "支持這個個案" : "支持救援個案醫療"}
                </h2>
                <p className="mt-2 text-sm leading-6 text-white/75">
                  {hasCustomCta
                    ? "你的支持會用於醫療、暫托、糧食與日常照護，讓更多動物等到安全的一天。"
                    : "你的捐助會用於醫療、暫托、糧食與日常照護，讓更多動物等到安全的一天。"}
                </p>
                {readOnly ? (
                  <p className="mt-4">{cta.label}</p>
                ) : (
                  <a href={cta.href} className="btn-primary min-h-11 mt-4 w-full text-sm!">
                    {cta.label}
                  </a>
                )}
              </div>
            )}
          </aside>
        </div>
      </section>

      {!readOnly && related.length > 0 ? (
        <section
          className="section bg-[var(--color-surface)]"
          aria-labelledby="related-stories-title"
        >
          <div className="public-container">
            <h2
              id="related-stories-title"
              className="font-display text-2xl font-bold text-[var(--color-panel)]"
            >
              相關故事
            </h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((story) => (
                <StoryCard key={story.id} story={story} search={search} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </PublicPageFrame>
  );
}
