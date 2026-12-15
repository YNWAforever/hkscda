import { expect, test } from "bun:test";
import {
  CONTENT_CARD_IMAGE_VARIANTS,
  publicAnimalImageSources,
  publicImageSources,
  publicImageThumbnailUrl,
} from "./publicImageSources";

const origin = "https://example.supabase.co";

test("public animal portraits retain their source aspect for staff focal crops", () => {
  const publicUrl = origin + "/storage/v1/object/public/animal-images/cat.jpg";
  expect(publicAnimalImageSources(publicUrl, origin, false)).toBeNull();
  const variants = publicAnimalImageSources(publicUrl, origin, true);
  expect(variants?.srcSet).toContain("width=320");
  expect(variants?.srcSet).not.toContain("height=");
  expect(variants?.srcSet).not.toContain("resize=");
  expect(variants?.srcSet).toContain("format=webp");
  expect(variants?.srcSet).toContain("960w");
  const detail = publicAnimalImageSources(publicUrl, origin, true, "detail");
  expect(detail?.srcSet).toContain("1280w");
  expect(detail?.srcSet).not.toContain("height=");
  expect(detail?.srcSet).not.toContain("resize=");
  expect(
    publicAnimalImageSources(
      origin + "/storage/v1/object/public/animal-draft-images/cat.jpg",
      origin,
      true,
    ),
  ).toBeNull();
  expect(
    publicAnimalImageSources(
      "https://other.invalid/storage/v1/object/public/animal-images/cat.jpg",
      origin,
      true,
    ),
  ).toBeNull();
});

test("content media can use the same renderer without accepting private or foreign URLs", () => {
  const publicUrl = origin + "/storage/v1/object/public/content-media/story/cover.jpg";
  const variants = publicImageSources(publicUrl, origin, CONTENT_CARD_IMAGE_VARIANTS, "33vw");
  expect(variants?.srcSet).toContain("/storage/v1/render/image/public/content-media/");
  expect(variants?.srcSet).toContain("width=640");
  expect(variants?.srcSet).toContain("height=480");
  expect(
    publicImageSources(origin + "/storage/v1/object/public/private/cat.jpg", origin, [], "33vw"),
  ).toBeNull();
});

test("thumbnails fall back to the original for unsupported URLs", () => {
  const publicUrl = origin + "/storage/v1/object/public/animal-images/cat.jpg";
  expect(publicImageThumbnailUrl(publicUrl, origin, 80)).toContain("width=80");
  expect(publicImageThumbnailUrl("https://other.invalid/cat.jpg", origin, 80)).toBe(
    "https://other.invalid/cat.jpg",
  );
});
