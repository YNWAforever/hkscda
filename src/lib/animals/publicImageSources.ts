export type PublicImageVariant = {
  width: number;
  height?: number;
  resize?: "cover" | "contain" | "fill";
};

export type ResponsiveImageSources = {
  srcSet: string;
  sizes: string;
};

const PUBLIC_IMAGE_PREFIX = "/storage/v1/object/public/";
const RENDER_IMAGE_PREFIX = "/storage/v1/render/image/public/";
const TRANSFORMABLE_BUCKETS = ["animal-images/", "content-media/"] as const;

export function publicImageTransformsEnabled(envValue: string | undefined) {
  return envValue !== "false";
}

function parsePublicImage(source: string, projectOrigin: string) {
  try {
    const origin = new URL(projectOrigin);
    const image = new URL(source);
    if (
      origin.protocol !== "https:" ||
      image.protocol !== "https:" ||
      image.origin !== origin.origin ||
      !image.pathname.startsWith(PUBLIC_IMAGE_PREFIX) ||
      image.search ||
      image.hash
    )
      return null;

    const bucketPath = image.pathname.slice(PUBLIC_IMAGE_PREFIX.length);
    if (!TRANSFORMABLE_BUCKETS.some((bucket) => bucketPath.startsWith(bucket))) return null;
    image.pathname = image.pathname.replace(PUBLIC_IMAGE_PREFIX, RENDER_IMAGE_PREFIX);
    return image;
  } catch {
    return null;
  }
}

function setVariant(image: URL, variant: PublicImageVariant, quality: number, format?: string) {
  image.searchParams.set("width", String(variant.width));
  if (variant.height !== undefined) {
    image.searchParams.set("height", String(variant.height));
    image.searchParams.set("resize", variant.resize ?? "cover");
  }
  image.searchParams.set("quality", String(quality));
  if (format) image.searchParams.set("format", format);
}

export function publicImageUrl(
  source: string,
  projectOrigin: string | undefined,
  variant: PublicImageVariant,
  options: { enabled?: boolean; quality?: number; format?: "webp" | "origin" } = {},
) {
  if (options.enabled === false || !projectOrigin) return source;
  const image = parsePublicImage(source, projectOrigin);
  if (!image) return source;

  setVariant(
    image,
    variant,
    options.quality ?? 72,
    options.format === "origin" ? undefined : (options.format ?? "webp"),
  );
  return image.toString();
}

export function publicImageSources(
  source: string,
  projectOrigin: string | undefined,
  variants: readonly PublicImageVariant[],
  sizes: string,
  options: { enabled?: boolean; quality?: number } = {},
): ResponsiveImageSources | null {
  if (options.enabled === false || !projectOrigin) return null;
  const image = parsePublicImage(source, projectOrigin);
  if (!image) return null;

  const srcSet = variants
    .map((variant) => {
      const next = new URL(image);
      setVariant(next, variant, options.quality ?? 72, "webp");
      return `${next.toString()} ${variant.width}w`;
    })
    .join(", ");

  return { srcSet, sizes };
}

export const CONTENT_CARD_IMAGE_VARIANTS = [
  { width: 320, height: 240 },
  { width: 640, height: 480 },
  { width: 960, height: 720 },
] as const;

export const CONTENT_WIDE_IMAGE_VARIANTS = [
  { width: 480, height: 270 },
  { width: 960, height: 540 },
] as const;

export const CONTENT_GALLERY_IMAGE_VARIANTS = [
  { width: 480, height: 360 },
  { width: 960, height: 720 },
] as const;

export function publicImageThumbnailUrl(
  source: string,
  projectOrigin: string | undefined,
  size = 80,
  enabled = true,
) {
  return publicImageUrl(
    source,
    projectOrigin,
    { width: size, height: size },
    { enabled, quality: 72 },
  );
}

export function publicAnimalImageSources(
  source: string,
  projectOrigin: string | undefined,
  enabled = true,
  shape: "card" | "detail" = "card",
): ResponsiveImageSources | null {
  const variants =
    shape === "detail"
      ? [{ width: 640 }, { width: 960 }, { width: 1280 }]
      : [{ width: 320 }, { width: 640 }, { width: 960 }];
  const sizes =
    shape === "detail"
      ? "(max-width: 1023px) 100vw, 55vw"
      : "(max-width: 640px) min(100vw, 24rem), (max-width: 1024px) 50vw, 33vw";
  return publicImageSources(source, projectOrigin, variants, sizes, { enabled });
}
