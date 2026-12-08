import { expect, test } from "bun:test";
import { publicAnimalImageSources } from "./publicImageSources";

const origin = "https://example.supabase.co";
test("only opt-in public animal photos receive responsive variants", () => {
  const publicUrl = origin + "/storage/v1/object/public/animal-images/cat.jpg";
  expect(publicAnimalImageSources(publicUrl, origin, false)).toBeNull();
  const variants = publicAnimalImageSources(publicUrl, origin, true);
  expect(variants?.srcSet).toContain("width=360");
  expect(variants?.srcSet).toContain("720w");
  expect(variants?.srcSet).toContain("1080w");
  // Width only: the browser applies the staff-chosen focal crop, so the transform
  // must not crop or pad to a fixed aspect first.
  expect(variants?.srcSet).not.toContain("resize=");
  expect(variants?.srcSet).not.toContain("height=");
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
