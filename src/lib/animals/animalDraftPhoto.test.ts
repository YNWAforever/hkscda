import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  ANIMAL_DRAFT_PHOTO_BUCKET,
  ANIMAL_DRAFT_PHOTO_READ_URL_TTL_SECONDS,
  animalDraftPhotoPaths,
  canonicalAnimalDraftPhotoPath,
} from "./animalDraftPhoto";
import { signAnimalDraftPhotoUrls } from "./animalDraftPhoto.server";

const animalId = "11111111-1111-4111-8111-111111111111";
const otherAnimalId = "22222222-2222-4222-8222-222222222222";
const version = "33333333-3333-4333-8333-333333333333";
const path = (name: string, options: { animal?: string; version?: string } = {}) =>
  `${options.animal ?? animalId}/${options.version ?? version}/${name}`;

describe("canonicalAnimalDraftPhotoPath", () => {
  test("accepts only the animal's canonical upload path", () => {
    expect(canonicalAnimalDraftPhotoPath(animalId, path("main.jpg"))).toBe(path("main.jpg"));
    expect(canonicalAnimalDraftPhotoPath(animalId, path("photo-1_2.webp"))).toBe(
      path("photo-1_2.webp"),
    );
    for (const rejected of [
      path("main.jpg", { animal: otherAnimalId }),
      `${animalId}/main.jpg`,
      `${animalId}/${version}/sub/main.jpg`,
      `${animalId}/not-a-uuid/main.jpg`,
      `${animalId}/${version}/../main.jpg`,
      `${animalId}/${version}/my photo.jpg`,
      `${animalId}/${version}/`,
      `${animalId}/${version}/..`,
      `${animalId}/${version}/a/b.jpg`,
      7,
      null,
    ])
      expect(canonicalAnimalDraftPhotoPath(animalId, rejected)).toBeNull();
  });

  test("requires the animal id itself to be a canonical UUID", () => {
    expect(
      canonicalAnimalDraftPhotoPath("not-a-uuid", `${animalId}/${version}/main.jpg`),
    ).toBeNull();
  });
});

describe("animalDraftPhotoPaths", () => {
  test("collects the saved main and gallery draft paths of this animal", () => {
    expect(
      animalDraftPhotoPaths(animalId, {
        draft_image_path: path("main.jpg"),
        gallery: [
          { draft_path: path("gallery-1.jpg") },
          { url: "https://example.test/public.jpg" },
          { draft_path: path("gallery-2.jpg") },
        ],
      }),
    ).toEqual([path("main.jpg"), path("gallery-1.jpg"), path("gallery-2.jpg")]);
  });

  test("dedupes repeated paths and ignores non-strings", () => {
    expect(
      animalDraftPhotoPaths(animalId, {
        draft_image_path: path("main.jpg"),
        gallery: [
          { draft_path: path("main.jpg") },
          { draft_path: null },
          { draft_path: 7 },
          "not-an-object",
        ],
      }),
    ).toEqual([path("main.jpg")]);
  });

  test("never signs another animal's path, a legacy path or a malformed body", () => {
    expect(
      animalDraftPhotoPaths(animalId, {
        draft_image_path: path("main.jpg", { animal: otherAnimalId }),
        gallery: [
          { draft_path: path("ok.jpg") },
          { draft_path: `${animalId}/legacy.jpg` },
          { draft_path: `${animalId}/${version}/../escape.jpg` },
        ],
      }),
    ).toEqual([path("ok.jpg")]);
    expect(animalDraftPhotoPaths(animalId, null)).toEqual([]);
    expect(animalDraftPhotoPaths(animalId, [])).toEqual([]);
    expect(animalDraftPhotoPaths("", { draft_image_path: path("main.jpg") })).toEqual([]);
  });

  test("uses the private draft bucket and a short-lived read URL", () => {
    expect(ANIMAL_DRAFT_PHOTO_BUCKET).toBe("animal-draft-images");
    expect(ANIMAL_DRAFT_PHOTO_READ_URL_TTL_SECONDS).toBe(600);
  });
});

describe("signAnimalDraftPhotoUrls", () => {
  const errors = spyOn(console, "error").mockImplementation(() => {});
  afterEach(() => {
    errors.mockClear();
  });
  afterAll(() => {
    errors.mockRestore();
  });

  test("maps each saved path to its signed read URL", async () => {
    const signed: string[] = [];
    const urls = await signAnimalDraftPhotoUrls({
      animalId,
      body: {
        draft_image_path: path("main.jpg"),
        gallery: [{ draft_path: path("gallery-1.jpg") }],
      },
      createSignedUrl: async (objectPath) => {
        signed.push(objectPath);
        return `https://signed.test/${objectPath}`;
      },
    });
    expect(urls).toEqual({
      [path("main.jpg")]: `https://signed.test/${path("main.jpg")}`,
      [path("gallery-1.jpg")]: `https://signed.test/${path("gallery-1.jpg")}`,
    });
    expect(signed.sort()).toEqual([path("gallery-1.jpg"), path("main.jpg")].sort());
  });

  test("a missing object is omitted without failing the read", async () => {
    const urls = await signAnimalDraftPhotoUrls({
      animalId,
      body: {
        draft_image_path: path("gone.jpg"),
        gallery: [{ draft_path: path("present.jpg") }],
      },
      createSignedUrl: async (objectPath) =>
        objectPath.endsWith("gone.jpg") ? null : `https://signed.test/${objectPath}`,
    });
    expect(urls).toEqual({ [path("present.jpg")]: `https://signed.test/${path("present.jpg")}` });
    expect(errors).not.toHaveBeenCalled();
  });

  test("a signing exception omits only that path and logs no payload", async () => {
    const urls = await signAnimalDraftPhotoUrls({
      animalId,
      body: {
        draft_image_path: path("broken.jpg"),
        gallery: [{ draft_path: path("present.jpg") }],
      },
      createSignedUrl: async (objectPath) => {
        if (objectPath.endsWith("broken.jpg")) throw new Error("storage unavailable");
        return `https://signed.test/${objectPath}`;
      },
    });
    expect(urls).toEqual({ [path("present.jpg")]: `https://signed.test/${path("present.jpg")}` });
    expect(errors).toHaveBeenCalledTimes(1);
    // Only a fixed diagnostic: no signed URL, private object path or error payload.
    const logged = errors.mock.calls.flat().join(" ");
    expect(errors.mock.calls[0]).toEqual(["Animal draft photo thumbnail unavailable"]);
    expect(logged).not.toContain("broken");
    expect(logged).not.toContain("signed.test");
    expect(logged).not.toContain("storage unavailable");
    expect(logged).not.toContain(animalId);
  });

  test("no draft paths yields an empty map and no signing calls", async () => {
    let calls = 0;
    const urls = await signAnimalDraftPhotoUrls({
      animalId,
      body: { draft_image_path: null, gallery: [] },
      createSignedUrl: async () => {
        calls += 1;
        return "https://signed.test/never";
      },
    });
    expect(urls).toEqual({});
    expect(calls).toBe(0);
  });
});
