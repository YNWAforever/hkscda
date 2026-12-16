import { useState } from "react";
import { Cat, Dog } from "lucide-react";
import type { Animal } from "../../types/animal";
import { photoFramingStyle } from "../../lib/animals/photoFraming";
import {
  publicAnimalImageSources,
  publicImageSources,
  publicImageTransformsEnabled,
} from "../../lib/animals/publicImageSources";

/** The portrait and its fallback occupy the same space, including after a load failure. */
export function AnimalPhoto({
  animal,
  detail = false,
  priority = false,
}: {
  animal: Animal;
  detail?: boolean;
  priority?: boolean;
}) {
  const [failedVariants, setFailedVariants] = useState<string[]>([]);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const failed = (url: string) => failedUrls.includes(url);
  const markFailed = (url: string) =>
    setFailedUrls((current) => (current.includes(url) ? current : [...current, url]));
  const hasPhoto = Boolean(animal.image_url && !failed(animal.image_url));
  const env = typeof import.meta.env === "undefined" ? undefined : import.meta.env;
  const transformsEnabled = publicImageTransformsEnabled(env?.VITE_PUBLIC_IMAGE_TRANSFORMS);
  const variants =
    animal.image_url && !failedVariants.includes(animal.image_url)
      ? publicAnimalImageSources(
          animal.image_url,
          env?.VITE_SUPABASE_URL,
          transformsEnabled,
          detail ? "detail" : "card",
        )
      : null;
  const gallery = detail
    ? (animal.gallery ?? [])
        .filter((item) => item.review_status === "approved" && item.url && !failed(item.url))
        .sort((a, b) => a.sort_order - b.sort_order)
    : [];
  const Icon = animal.type === "dog" ? Dog : Cat;
  const framing = detail ? null : animal.image_card_framing;
  const focal = (value: number | null | undefined) => {
    const number = typeof value === "number" && Number.isFinite(value) ? value : 50;
    return Math.min(100, Math.max(0, number));
  };
  return (
    <div
      className={
        detail
          ? "animal-profile-photo animal-profile-photo-detail detail-gallery"
          : `animal-profile-photo animal-profile-photo-card public-animal-media${framing ? " relative animal-profile-photo-framed" : ""}`
      }
    >
      {hasPhoto ? (
        <img
          src={animal.image_url!}
          alt={animal.name + "的相片"}
          width={detail ? 1200 : 800}
          height={detail ? 1200 : 800}
          style={
            framing
              ? photoFramingStyle(framing)
              : {
                  objectPosition: `${focal(animal.image_focal_x)}% ${focal(animal.image_focal_y)}%`,
                }
          }
          srcSet={variants?.srcSet}
          sizes={
            variants?.sizes ??
            (detail
              ? "(max-width: 1023px) 100vw, 55vw"
              : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw")
          }
          loading={detail || priority ? "eager" : "lazy"}
          fetchPriority={detail || priority ? "high" : undefined}
          decoding="async"
          onError={() => {
            if (variants) setFailedVariants((current) => [...current, animal.image_url!]);
            else markFailed(animal.image_url!);
          }}
        />
      ) : (
        <div
          className={
            "animal-profile-photo-empty " +
            (detail ? "detail-image-fallback" : "public-animal-fallback")
          }
        >
          <Icon aria-hidden="true" />
          {/* The name is already the card or page heading; here it only keeps
              the placeholder from reading as an empty square. */}
          <strong aria-hidden="true">{animal.name}</strong>
          <small>暫未有相片</small>
        </div>
      )}
      {gallery.map((item) => {
        const url = item.url!;
        const galleryVariants = failedVariants.includes(url)
          ? null
          : publicImageSources(
              url,
              env?.VITE_SUPABASE_URL,
              [{ width: 480 }, { width: 960 }],
              "(max-width: 640px) 100vw, 50vw",
              { enabled: transformsEnabled },
            );
        return (
          <figure key={item.id}>
            <img
              src={url}
              srcSet={galleryVariants?.srcSet}
              sizes={galleryVariants?.sizes}
              alt={item.alt_zh}
              loading="lazy"
              decoding="async"
              width={960}
              height={720}
              style={{ objectPosition: item.focal_x + "% " + item.focal_y + "%" }}
              onError={() => {
                if (galleryVariants) setFailedVariants((current) => [...current, url]);
                else markFailed(url);
              }}
            />
            {item.source && (
              <figcaption className="text-xs text-[var(--color-text-muted)]">
                相片來源：{item.source}
              </figcaption>
            )}
          </figure>
        );
      })}
    </div>
  );
}
