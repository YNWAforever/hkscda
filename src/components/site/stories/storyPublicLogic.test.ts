import { describe, expect, test } from "bun:test";

import type { ContentSummary } from "../../../lib/content/types";
import {
  animalTypeLabel,
  filterStoryCards,
  publicStatusLabel,
  reportAction,
  storyCta,
} from "./storyPublicLogic";

function makeStory({
  id,
  ...overrides
}: Partial<Omit<ContentSummary, "id">> & {
  id: string;
  type?: ContentSummary["type"];
  storyProfile?: NonNullable<ContentSummary["storyProfile"]> | null;
}): ContentSummary {
  const storyProfile = overrides.storyProfile ?? {
    contentItemId: id,
    animalType: "cat",
    publicStatus: "medical_care",
    rescueRegion: "灣仔",
    rescueDate: null,
    showOnMap: true,
    publicMapLabel: "灣仔一帶",
    publicLat: null,
    publicLng: null,
    internalAddress: null,
    internalLocationNotes: null,
    isFeatured: false,
  };

  return {
    id,
    slug: `${id}-story`,
    type: overrides.type ?? "rescue_story",
    title: overrides.title ?? `Story ${id}`,
    subtitle: null,
    summary: "Public rescue summary",
    coverMediaId: null,
    coverImageUrl: null,
    status: "published",
    publishedAt: "2026-01-01T00:00:00.000Z",
    ctaLabel: null,
    ctaUrl: null,
    storyProfile,
    latestPublicUpdate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const stories: ContentSummary[] = [
  makeStory({ id: "a" }),
  makeStory({
    id: "b",
    storyProfile: {
      contentItemId: "b",
      animalType: "dog",
      publicStatus: "adopted",
      rescueRegion: "深水埗",
      rescueDate: null,
      showOnMap: true,
      publicMapLabel: "深水埗一帶",
      publicLat: null,
      publicLng: null,
      internalAddress: null,
      internalLocationNotes: null,
      isFeatured: false,
    },
  }),
  makeStory({ id: "c", type: "event", storyProfile: null }),
];

describe("story public logic", () => {
  test("filters rescue story cards by animal type", () => {
    expect(filterStoryCards(stories, { animalType: "cat" }).map((story) => story.id)).toEqual([
      "a",
    ]);
  });

  test("filters rescue story cards by public status", () => {
    expect(filterStoryCards(stories, { publicStatus: "adopted" }).map((story) => story.id)).toEqual(
      ["b"],
    );
  });

  test("filters rescue story cards by rescue region", () => {
    expect(filterStoryCards(stories, { rescueRegion: "灣仔" }).map((story) => story.id)).toEqual([
      "a",
    ]);
  });

  test("returns public Chinese status labels", () => {
    expect(publicStatusLabel("medical_care")).toBe("醫療照護");
    expect(publicStatusLabel("ready_for_adoption")).toBe("準備領養");
  });
});

describe("storyCta", () => {
  test("uses the content's own CTA when both label and safe url are present", () => {
    expect(storyCta({ ctaLabel: "了解牠的故事", ctaUrl: "/sponsors" })).toEqual({
      href: "/sponsors",
      label: "了解牠的故事",
    });
  });
  test("falls back to the donation CTA when either is missing", () => {
    expect(storyCta({ ctaLabel: null, ctaUrl: "/sponsors" }).href).toBe("/donate?purpose=medical");
    expect(storyCta({ ctaLabel: "x", ctaUrl: null }).href).toBe("/donate?purpose=medical");
  });
  test("rejects an unsafe url", () => {
    expect(storyCta({ ctaLabel: "x", ctaUrl: "javascript:alert(1)" }).href).toBe(
      "/donate?purpose=medical",
    );
  });
  test("falls back for a backslash path that navigates off-site", () => {
    expect(storyCta({ ctaLabel: "x", ctaUrl: "/\\example.com/x" }).href).toBe(
      "/donate?purpose=medical",
    );
  });
  test("rejects a protocol-relative url", () => {
    expect(storyCta({ ctaLabel: "x", ctaUrl: "//evil.com" }).href).toBe("/donate?purpose=medical");
  });
});

describe("reportAction", () => {
  test.each([null, "/donate?purpose=medical", "javascript:alert(1)"])(
    "uses the annual report index when the configured destination is %s",
    (url) => {
      expect(reportAction(url)).toEqual({
        href: "/report/audit",
        label: "查看年度報告列表",
      });
    },
  );
});

describe("animalTypeLabel", () => {
  test("labels every animal type in Traditional Chinese", () => {
    expect(animalTypeLabel("cat")).toBe("貓");
    expect(animalTypeLabel("dog")).toBe("狗");
    expect(animalTypeLabel("mixed")).toBe("貓狗");
    expect(animalTypeLabel("unknown")).toBe("未知");
  });
});
