import { ExternalLink, Play } from "lucide-react";
import { useState } from "react";
import type { SocialVideo } from "../../../lib/content/socialVideo";

type StoryVideosProps = {
  videos: SocialVideo[];
  storyTitle: string;
  poster: string | null;
};

export function StoryVideos({ videos, storyTitle, poster }: StoryVideosProps) {
  if (!videos.length) return null;

  return (
    <section aria-labelledby="story-videos-heading" className="space-y-4">
      <h2
        id="story-videos-heading"
        className="font-display text-2xl font-bold text-[var(--color-panel)]"
      >
        影片記錄
      </h2>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {videos.map((video, index) => (
          <SocialVideoCard
            key={video.watchUrl}
            video={video}
            title={`${storyTitle} · 影片 ${index + 1}`}
            poster={poster}
          />
        ))}
      </div>
    </section>
  );
}

function SocialVideoCard({
  video,
  title,
  poster,
}: {
  video: SocialVideo;
  title: string;
  poster: string | null;
}) {
  const [loaded, setLoaded] = useState(false);
  const instagram = video.platform === "Instagram";
  return (
    <figure className="min-w-0 overflow-hidden rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]">
      <button
        type="button"
        aria-expanded={loaded}
        aria-label={loaded ? `關閉 ${video.platform} 影片` : undefined}
        onClick={() => setLoaded(!loaded)}
        className={
          loaded
            ? "block min-h-11 w-full px-4 text-start text-sm font-semibold text-[var(--color-primary)]"
            : "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-[var(--color-surface-offset)] p-4"
        }
      >
        {loaded ? (
          "關閉影片"
        ) : (
          <>
            {poster ? (
              <img
                src={poster}
                alt=""
                loading="lazy"
                className="absolute inset-0 size-full object-cover"
              />
            ) : null}
            <span className="relative inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--color-panel)] px-4 py-2 text-sm font-bold text-white">
              <Play className="size-4" aria-hidden="true" />
              {instagram ? "載入 Instagram 影片預覽" : "載入 Facebook 影片"}
            </span>
          </>
        )}
      </button>
      {loaded ? (
        <iframe
          src={video.embedUrl}
          className={
            instagram
              ? "block h-[min(180vw,44rem)] w-full border-0"
              : "block aspect-[9/16] w-full border-0"
          }
          title={`${video.platform} · ${title}`}
          allow="fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : null}
      <figcaption className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <a
          href={video.watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1 font-semibold text-[var(--color-primary)] underline underline-offset-4"
        >
          在 {video.platform} 開啟 <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      </figcaption>
    </figure>
  );
}
