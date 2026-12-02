import { describe, expect, test } from "bun:test";

import type { ContentMedia, StoryUpdate } from "../../../lib/content/types";
import {
  contentChildErrorKey,
  contentMediaEditDelta,
  contentMediaEditForm,
  hasEditValues,
  storyUpdateEditDelta,
  storyUpdateEditForm,
} from "./contentChildLogic";

const timestamps = {
  createdAt: "2026-07-05T10:00:00.000Z",
  updatedAt: "2026-07-05T10:00:00.000Z",
};

function update(overrides: Partial<StoryUpdate> = {}): StoryUpdate {
  return {
    id: "77777777-7777-4777-8777-777777777777",
    contentItemId: "99999999-aaaa-4333-8444-555555555555",
    kind: "general",
    title: "Open day",
    body: "Doors open at ten.",
    bodyLoaded: true,
    occurredAt: "2026-07-05T02:30:45.000Z",
    visibility: "public",
    shouldGenerateAdopterDrafts: false,
    media: [],
    ...timestamps,
    ...overrides,
  };
}

function media(overrides: Partial<ContentMedia> = {}): ContentMedia {
  return {
    id: "88888888-8888-4888-8888-888888888888",
    contentItemId: "99999999-aaaa-4333-8444-555555555555",
    storyUpdateId: null,
    url: "https://example.test/photo.jpg",
    storageBucket: "content-media",
    storagePath: "99999999-aaaa-4333-8444-555555555555/photo.jpg",
    altText: "A cat by the window",
    caption: "Afternoon light",
    sortOrder: 0,
    isCover: false,
    ...timestamps,
    ...overrides,
  };
}

describe("story update in-place edits (UX round 2, #8)", () => {
  test("formats the saved timestamp as Hong Kong wall clock and keeps the sparse baseline", () => {
    const form = storyUpdateEditForm(update());
    expect(form.occurredAt).toBe("2026-07-05T10:30");
    expect(form).toMatchObject({ kind: "general", title: "Open day", visibility: "public" });
  });

  test("a title-only edit sends no timestamp, so the original seconds survive", () => {
    const saved = storyUpdateEditForm(update());
    const delta = storyUpdateEditDelta({ ...saved, title: "Open day (updated)" }, saved);
    expect(delta.invalidOccurredAt).toBe(false);
    expect(delta.values).toEqual({ title: "Open day (updated)" });
    expect(delta.values.occurredAt).toBeUndefined();
  });

  test("a body-only edit keeps the visibility a colleague may have changed", () => {
    const saved = storyUpdateEditForm(update());
    const delta = storyUpdateEditDelta({ ...saved, body: "Doors open at eleven." }, saved);
    expect(delta.values).toEqual({ body: "Doors open at eleven." });
    expect(delta.values.visibility).toBeUndefined();
  });

  test("clearing the body and changing visibility/time are sent explicitly", () => {
    const saved = storyUpdateEditForm(update());
    const cleared = storyUpdateEditDelta({ ...saved, body: "" }, saved);
    expect(cleared.values).toEqual({ body: "" });

    const changed = storyUpdateEditDelta(
      { ...saved, occurredAt: "2026-07-05T11:00", visibility: "internal" },
      saved,
    );
    expect(changed.invalidOccurredAt).toBe(false);
    expect(changed.values).toEqual({
      occurredAt: "2026-07-05T03:00:00.000Z",
      visibility: "internal",
    });
  });

  test("an invalid datetime is reported without sending a field", () => {
    const saved = storyUpdateEditForm(update());
    const delta = storyUpdateEditDelta({ ...saved, occurredAt: "not a date" }, saved);
    expect(delta.invalidOccurredAt).toBe(true);
    expect(hasEditValues(delta.values)).toBe(false);
  });

  test("changing a field back to the saved value sends nothing", () => {
    const saved = storyUpdateEditForm(update());
    expect(storyUpdateEditDelta(saved, saved).values).toEqual({});
    expect(hasEditValues(storyUpdateEditDelta(saved, saved).values)).toBe(false);
  });
});

describe("photo metadata in-place edits (UX round 2, #9)", () => {
  test("a photo card exposes its caption and cover state", () => {
    expect(contentMediaEditForm(media({ caption: null }))).toEqual({
      altText: "A cat by the window",
      caption: "",
      isCover: false,
    });
  });

  test("an alt-only edit never sends the cover flag, so it cannot reassert an old cover", () => {
    const saved = contentMediaEditForm(media({ isCover: false }));
    const delta = contentMediaEditDelta({ ...saved, altText: "A sleeping cat" }, saved);
    expect(delta).toEqual({ altText: "A sleeping cat" });
    expect(delta.isCover).toBeUndefined();
  });

  test("a cover quick action sends only the cover flag, so it cannot reassert old text", () => {
    const saved = contentMediaEditForm(media());
    expect(contentMediaEditDelta({ ...saved, isCover: true }, saved)).toEqual({ isCover: true });
    expect(contentMediaEditDelta({ ...saved, isCover: true }, saved).altText).toBeUndefined();
  });

  test("a caption-only edit sends only the caption, including clearing it", () => {
    const saved = contentMediaEditForm(media());
    expect(contentMediaEditDelta({ ...saved, caption: "New caption" }, saved)).toEqual({
      caption: "New caption",
    });
    expect(contentMediaEditDelta({ ...saved, caption: "" }, saved)).toEqual({ caption: "" });
  });
});

describe("known child-edit refusals", () => {
  test("maps the structured status/code to the localized sentence", () => {
    expect(contentChildErrorKey({ status: 409, code: "conflict" })).toBe("conflict");
    expect(contentChildErrorKey({ status: 422, code: "media_cover_internal" })).toBe(
      "media_cover_internal",
    );
    expect(contentChildErrorKey({ status: 422 })).toBe("invalid");
    expect(contentChildErrorKey({ status: 404 })).toBe("not_found");
    expect(contentChildErrorKey({ status: 400 })).toBe("invalid");
    expect(contentChildErrorKey(new Error("network"))).toBe("generic");
    expect(contentChildErrorKey(null)).toBe("generic");
  });
});
